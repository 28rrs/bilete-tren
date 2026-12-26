from __future__ import annotations

from pathlib import Path

from app.timetable import TimetableService

STATIONS_FILE = Path(__file__).resolve().parent.parent / "app" / "data" / "stations.json"


def test_sqlite_seeding_and_idempotency(tmp_path):
    db_path = tmp_path / "timetable.sqlite3"
    svc = TimetableService(db_path, STATIONS_FILE)
    stats1 = svc.stats()
    assert stats1["stations"] >= 1500
    assert stats1["aliases"] > 0
    assert stats1["trains"] == 0

    # Builtin aliases resolve properly
    a, b = svc.resolve_route("rm sarat - focsani")
    assert a.name == "Râmnicu Sărat"
    assert b.name == "Focșani"
    assert svc.resolve_station("buc nord").name == "București Nord"

    # Second initialization is idempotent
    svc2 = TimetableService(db_path, STATIONS_FILE)
    assert svc2.stats() == stats1


def test_custom_alias_persists_across_reload(tmp_path):
    db_path = tmp_path / "timetable.sqlite3"
    svc = TimetableService(db_path, STATIONS_FILE)
    saved = svc.add_alias("acasa", "Râmnicu Sărat")
    assert saved["station_name"] == "Râmnicu Sărat"
    assert saved["source"] == "user"
    assert svc.resolve_station("acasa").name == "Râmnicu Sărat"

    # Reload service from SQLite DB
    svc_reloaded = TimetableService(db_path, STATIONS_FILE)
    assert svc_reloaded.resolve_station("acasa").name == "Râmnicu Sărat"
    assert svc_reloaded.stats()["user_aliases"] == 1


def test_observed_train_upsert_and_lookup(tmp_path):
    db_path = tmp_path / "timetable.sqlite3"
    svc = TimetableService(db_path, STATIONS_FILE)

    svc.upsert_observed_train(
        operator="cfr",
        category="R",
        number="18401",
        origin_name="Râmnicu Sărat",
        destination_name="Focșani",
        departure_time="08:15",
        arrival_time="09:05",
        travel_date="2026-12-27",
    )
    assert svc.stats()["trains"] == 1

    found = svc.find_trains(operator="cfr", origin="rm sarat", destination="focsani")
    assert len(found) == 1
    assert found[0]["label"] == "R 18401"
    assert found[0]["departure_time"] == "08:15"
    assert found[0]["arrival_time"] == "09:05"

    # Updating with empty times preserves previously observed times
    svc.upsert_observed_train(
        operator="cfr",
        category="R",
        number="18401",
        origin_name="Râmnicu Sărat",
        destination_name="Focșani",
        departure_time="",
        arrival_time="",
        travel_date="2026-12-28",
    )
    found2 = svc.find_trains(train_number="18401")
    assert len(found2) == 1
    assert found2[0]["departure_time"] == "08:15"
    assert found2[0]["travel_date"] == "2026-12-28"
