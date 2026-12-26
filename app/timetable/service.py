from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from ..stations import (
    Station,
    StationCatalog,
    StationError,
    fold_text,
    resolve_route as catalog_resolve_route,
    search_catalog,
)
from .db import TimetableDB


class TimetableService:
    """Facade combining the in-memory StationCatalog with the local SQLite timetable DB."""

    def __init__(self, db_path: Path, stations_file: Path):
        self.stations_file = Path(stations_file)
        raw_bytes = self.stations_file.read_bytes()
        stations_raw = json.loads(raw_bytes.decode("utf-8"))
        self.catalog = StationCatalog(stations_raw)
        self.db = TimetableDB(db_path)

        builtin_aliases = {alias: st.name for alias, st in self.catalog.aliases.items()}
        fingerprint = hashlib.sha256(
            raw_bytes + json.dumps(sorted(builtin_aliases.items()), ensure_ascii=False).encode("utf-8")
        ).hexdigest()[:24]
        self.db.seed_stations(stations_raw, builtin_aliases, fingerprint)

        # Merge user-added aliases from SQLite into the active catalog.
        for item in self.db.list_aliases(source="user"):
            target = self.catalog.by_name.get(item["station_name"])
            if target is not None:
                self.catalog.aliases[item["alias_folded"]] = target

    def resolve_station(self, text: str) -> Station:
        return self.catalog.resolve(text)

    def resolve_route(self, text: str) -> tuple[Station, Station]:
        return catalog_resolve_route(self.catalog, text)

    def search_stations(self, query: str, limit: int = 8) -> list[Station]:
        return search_catalog(self.catalog, query, limit=limit)

    def list_aliases(self, source: str | None = None) -> list[dict[str, str]]:
        return self.db.list_aliases(source=source)

    def add_alias(self, alias: str, station_name: str) -> dict[str, str]:
        alias_raw = " ".join((alias or "").split())
        alias_folded = fold_text(alias_raw)
        if not alias_folded or len(alias_folded) < 2:
            raise StationError("Aliasul trebuie să conțină cel puțin 2 litere sau cifre.")
        if len(alias_raw) > 60:
            raise StationError("Aliasul nu poate depăși 60 de caractere.")
        target = self.catalog.resolve(station_name)
        saved = self.db.add_alias(alias_raw, alias_folded, target.name, source="user")
        self.catalog.aliases[alias_folded] = target
        return saved

    def upsert_observed_train(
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
        stops: list[dict[str, str]] | None = None,
    ) -> dict[str, Any]:
        return self.db.upsert_train(
            operator=operator,
            category=category,
            number=number,
            label=label,
            origin_name=origin_name,
            destination_name=destination_name,
            departure_time=departure_time,
            arrival_time=arrival_time,
            travel_date=travel_date,
            source="observed",
            stops=stops,
        )

    def import_trains(self, records: list[dict[str, Any]]) -> int:
        return self.db.import_trains(records)

    def find_trains(
        self,
        *,
        operator: str | None = None,
        origin: str | None = None,
        destination: str | None = None,
        train_number: str | None = None,
        limit: int = 30,
    ) -> list[dict[str, Any]]:
        origin_name = self.catalog.resolve(origin).name if (origin and origin.strip()) else None
        destination_name = (
            self.catalog.resolve(destination).name if (destination and destination.strip()) else None
        )
        return self.db.find_trains(
            operator=operator,
            origin_name=origin_name,
            destination_name=destination_name,
            train_number=train_number,
            limit=limit,
        )

    def stats(self) -> dict[str, int]:
        return self.db.stats()
