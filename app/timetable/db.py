from __future__ import annotations

import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ..stations import fold_text, slugify_station

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS stations (
    id INTEGER PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    slug TEXT NOT NULL,
    folded TEXT NOT NULL,
    important INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_stations_folded ON stations(folded);
CREATE INDEX IF NOT EXISTS idx_stations_slug ON stations(slug);

CREATE TABLE IF NOT EXISTS station_aliases (
    alias_folded TEXT PRIMARY KEY,
    alias_raw TEXT NOT NULL,
    station_name TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'builtin'
);

CREATE TABLE IF NOT EXISTS trains (
    id INTEGER PRIMARY KEY,
    operator TEXT NOT NULL,
    category TEXT NOT NULL,
    number TEXT NOT NULL,
    label TEXT NOT NULL,
    origin_name TEXT NOT NULL,
    destination_name TEXT NOT NULL,
    departure_time TEXT DEFAULT '',
    arrival_time TEXT DEFAULT '',
    travel_date TEXT DEFAULT '',
    source TEXT NOT NULL DEFAULT 'observed',
    updated_at TEXT NOT NULL,
    UNIQUE(operator, category, number, origin_name, destination_name)
);
CREATE INDEX IF NOT EXISTS idx_trains_lookup ON trains(operator, origin_name, destination_name);
CREATE INDEX IF NOT EXISTS idx_trains_number ON trains(number);

CREATE TABLE IF NOT EXISTS train_stops (
    id INTEGER PRIMARY KEY,
    train_id INTEGER NOT NULL REFERENCES trains(id) ON DELETE CASCADE,
    stop_order INTEGER NOT NULL,
    station_name TEXT NOT NULL,
    arrival_time TEXT DEFAULT '',
    departure_time TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_train_stops_train ON train_stops(train_id, stop_order);

CREATE TABLE IF NOT EXISTS metadata (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def _now_utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class TimetableDB:
    """Thread-safe SQLite store for stations, aliases, and cached/observed trains."""

    def __init__(self, db_path: Path):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=5.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA journal_mode = WAL;")
        return conn

    def _init_schema(self) -> None:
        with self._lock:
            conn = self._connect()
            try:
                conn.executescript(_SCHEMA_SQL)
                conn.commit()
            finally:
                conn.close()

    def seed_stations(
        self,
        stations_raw: list[dict[str, Any]],
        builtin_aliases: dict[str, str],
        fingerprint: str,
    ) -> bool:
        """Idempotently seed stations and builtin aliases. Returns True if seeded."""
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT value FROM metadata WHERE key = 'stations_fingerprint'"
                ).fetchone()
                if row and row["value"] == fingerprint:
                    return False

                with conn:
                    conn.executemany(
                        """
                        INSERT INTO stations (name, slug, folded, important)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(name) DO UPDATE SET
                            slug = excluded.slug,
                            folded = excluded.folded,
                            important = excluded.important
                        """,
                        [
                            (
                                str(item["name"]),
                                slugify_station(str(item["name"])),
                                fold_text(str(item["name"])),
                                1 if item.get("important") else 0,
                            )
                            for item in stations_raw
                        ],
                    )
                    conn.executemany(
                        """
                        INSERT INTO station_aliases (alias_folded, alias_raw, station_name, source)
                        VALUES (?, ?, ?, 'builtin')
                        ON CONFLICT(alias_folded) DO UPDATE SET
                            station_name = excluded.station_name
                        WHERE station_aliases.source = 'builtin'
                        """,
                        [
                            (fold_text(alias), alias, station_name)
                            for alias, station_name in builtin_aliases.items()
                            if fold_text(alias)
                        ],
                    )
                    conn.execute(
                        """
                        INSERT INTO metadata (key, value) VALUES ('stations_fingerprint', ?)
                        ON CONFLICT(key) DO UPDATE SET value = excluded.value
                        """,
                        (fingerprint,),
                    )
                return True
            finally:
                conn.close()

    def list_aliases(self, source: str | None = None) -> list[dict[str, str]]:
        with self._lock:
            conn = self._connect()
            try:
                if source:
                    rows = conn.execute(
                        "SELECT alias_folded, alias_raw, station_name, source "
                        "FROM station_aliases WHERE source = ? ORDER BY alias_folded",
                        (source,),
                    ).fetchall()
                else:
                    rows = conn.execute(
                        "SELECT alias_folded, alias_raw, station_name, source "
                        "FROM station_aliases ORDER BY source DESC, alias_folded"
                    ).fetchall()
                return [
                    {
                        "alias": r["alias_raw"],
                        "alias_folded": r["alias_folded"],
                        "station_name": r["station_name"],
                        "source": r["source"],
                    }
                    for r in rows
                ]
            finally:
                conn.close()

    def add_alias(
        self,
        alias_raw: str,
        alias_folded: str,
        station_name: str,
        source: str = "user",
    ) -> dict[str, str]:
        with self._lock:
            conn = self._connect()
            try:
                with conn:
                    conn.execute(
                        """
                        INSERT INTO station_aliases (alias_folded, alias_raw, station_name, source)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(alias_folded) DO UPDATE SET
                            alias_raw = excluded.alias_raw,
                            station_name = excluded.station_name,
                            source = excluded.source
                        """,
                        (alias_folded, alias_raw, station_name, source),
                    )
                return {
                    "alias": alias_raw,
                    "alias_folded": alias_folded,
                    "station_name": station_name,
                    "source": source,
                }
            finally:
                conn.close()

    def upsert_train(
        self,
        *,
        operator: str,
        category: str,
        number: str,
        origin_name: str,
        destination_name: str,
        label: str | None = None,
        departure_time: str = "",
        arrival_time: str = "",
        travel_date: str = "",
        source: str = "observed",
        stops: list[dict[str, str]] | None = None,
    ) -> dict[str, Any]:
        clean_op = (operator or "cfr").strip().lower()
        clean_cat = (category or "").strip().upper()
        clean_num = str(number or "").strip()
        clean_label = (label or f"{clean_cat} {clean_num}").strip()
        updated_at = _now_utc_iso()
        with self._lock:
            conn = self._connect()
            try:
                with conn:
                    conn.execute(
                        """
                        INSERT INTO trains (
                            operator, category, number, label,
                            origin_name, destination_name,
                            departure_time, arrival_time, travel_date,
                            source, updated_at
                        )
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(operator, category, number, origin_name, destination_name)
                        DO UPDATE SET
                            label = excluded.label,
                            departure_time = CASE WHEN excluded.departure_time != '' THEN excluded.departure_time ELSE trains.departure_time END,
                            arrival_time = CASE WHEN excluded.arrival_time != '' THEN excluded.arrival_time ELSE trains.arrival_time END,
                            travel_date = CASE WHEN excluded.travel_date != '' THEN excluded.travel_date ELSE trains.travel_date END,
                            source = excluded.source,
                            updated_at = excluded.updated_at
                        """,
                        (
                            clean_op,
                            clean_cat,
                            clean_num,
                            clean_label,
                            origin_name,
                            destination_name,
                            departure_time or "",
                            arrival_time or "",
                            travel_date or "",
                            source or "observed",
                            updated_at,
                        ),
                    )
                    train_row = conn.execute(
                        """
                        SELECT id, operator, category, number, label, origin_name, destination_name,
                               departure_time, arrival_time, travel_date, source, updated_at
                        FROM trains
                        WHERE operator = ? AND category = ? AND number = ?
                          AND origin_name = ? AND destination_name = ?
                        """,
                        (clean_op, clean_cat, clean_num, origin_name, destination_name),
                    ).fetchone()
                    train_id = train_row["id"]
                    if stops:
                        conn.execute("DELETE FROM train_stops WHERE train_id = ?", (train_id,))
                        conn.executemany(
                            """
                            INSERT INTO train_stops (train_id, stop_order, station_name, arrival_time, departure_time)
                            VALUES (?, ?, ?, ?, ?)
                            """,
                            [
                                (
                                    train_id,
                                    idx,
                                    str(stop.get("station_name", "")),
                                    str(stop.get("arrival_time", "")),
                                    str(stop.get("departure_time", "")),
                                )
                                for idx, stop in enumerate(stops)
                                if stop.get("station_name")
                            ],
                        )
                return dict(train_row)
            finally:
                conn.close()

    def import_trains(self, records: list[dict[str, Any]]) -> int:
        count = 0
        for rec in records:
            if not isinstance(rec, dict):
                continue
            number = str(rec.get("number", "")).strip()
            origin_name = str(rec.get("origin_name", "")).strip()
            destination_name = str(rec.get("destination_name", "")).strip()
            if not (number and origin_name and destination_name):
                continue
            self.upsert_train(
                operator=str(rec.get("operator", "cfr")),
                category=str(rec.get("category", "")),
                number=number,
                label=rec.get("label"),
                origin_name=origin_name,
                destination_name=destination_name,
                departure_time=str(rec.get("departure_time", "")),
                arrival_time=str(rec.get("arrival_time", "")),
                travel_date=str(rec.get("travel_date", "")),
                source=str(rec.get("source", "import")),
                stops=rec.get("stops") if isinstance(rec.get("stops"), list) else None,
            )
            count += 1
        return count

    def find_trains(
        self,
        *,
        operator: str | None = None,
        origin_name: str | None = None,
        destination_name: str | None = None,
        train_number: str | None = None,
        limit: int = 30,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if operator:
            clauses.append("operator = ?")
            params.append(operator.strip().lower())
        if origin_name:
            clauses.append("origin_name = ?")
            params.append(origin_name)
        if destination_name:
            clauses.append("destination_name = ?")
            params.append(destination_name)
        if train_number:
            clauses.append("number = ?")
            params.append(str(train_number).strip())

        sql = (
            "SELECT id, operator, category, number, label, origin_name, destination_name, "
            "departure_time, arrival_time, travel_date, source, updated_at FROM trains"
        )
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY updated_at DESC, id DESC LIMIT ?"
        params.append(max(1, min(int(limit), 100)))

        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute(sql, params).fetchall()
                return [dict(r) for r in rows]
            finally:
                conn.close()

    def stats(self) -> dict[str, int]:
        with self._lock:
            conn = self._connect()
            try:
                stations = conn.execute("SELECT COUNT(*) FROM stations").fetchone()[0]
                aliases = conn.execute("SELECT COUNT(*) FROM station_aliases").fetchone()[0]
                user_aliases = conn.execute(
                    "SELECT COUNT(*) FROM station_aliases WHERE source = 'user'"
                ).fetchone()[0]
                trains = conn.execute("SELECT COUNT(*) FROM trains").fetchone()[0]
                return {
                    "stations": int(stations),
                    "aliases": int(aliases),
                    "user_aliases": int(user_aliases),
                    "trains": int(trains),
                }
            finally:
                conn.close()
