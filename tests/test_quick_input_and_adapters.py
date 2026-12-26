from __future__ import annotations

from datetime import date, datetime
from pathlib import Path

import pytest

from app.adapters import CfrAdapter, RegioAdapter, TransferoviarAdapter, create_registry, normalize_operator
from app.cfr_url import build_search_url
from app.config import BUCHAREST_TZ
from app.quick_input import InputError, parse_date_text, search_from_fields, search_from_query, upcoming_weekend
from app.stations import load_catalog

STATIONS_FILE = Path(__file__).resolve().parent.parent / "app" / "data" / "stations.json"


def _catalog():
    return load_catalog(STATIONS_FILE)


def test_quick_query_example():
    now = datetime(2026, 12, 26, 12, 0, tzinfo=BUCHAREST_TZ)
    spec = search_from_query("r18401, rm sarat - focsani, 27.12.2026", _catalog(), now)
    assert spec.train.label == "R 18401"
    assert spec.origin.name == "Râmnicu Sărat"
    assert spec.destination.name == "Focșani"
    assert spec.date_display == "27.12.2026"
    assert spec.day_offset == 1
    assert spec.operator == "cfr"
    assert spec.travel_class == 2
    assert spec.discount == "elev"

    url = build_search_url("https://bilete.cfrcalatori.ro", spec)
    assert "Ramnicu-Sarat/Focsani" in url
    assert "DepartureDate=27.12.2026" in url


def test_quick_query_with_operator_class_discount_and_weekend():
    # 2026-12-23 is a Wednesday
    now = datetime(2026, 12, 23, 10, 0, tzinfo=BUCHAREST_TZ)
    spec = search_from_query(
        "r18401 rm sarat - focsani weekendul acesta cfr calatori clasa a 2-a elev",
        _catalog(),
        now,
    )
    assert spec.train.label == "R 18401"
    assert spec.origin.name == "Râmnicu Sărat"
    assert spec.destination.name == "Focșani"
    assert spec.travel_date == date(2026, 12, 26)  # Saturday


def test_separate_origin_and_destination():
    now = datetime(2026, 12, 26, 12, 0, tzinfo=BUCHAREST_TZ)
    spec = search_from_fields(
        "R 18401",
        None,
        "27.12.2026",
        _catalog(),
        now,
        origin_text="rm sarat",
        destination_text="focsani",
    )
    assert spec.origin.name == "Râmnicu Sărat"
    assert spec.destination.name == "Focșani"

    with pytest.raises(InputError) as exc:
        search_from_fields("R 18401", None, "27.12.2026", _catalog(), now, origin_text="rm sarat")
    assert exc.value.field == "destination"

    with pytest.raises(InputError) as exc2:
        search_from_fields(
            "R 18401", None, "27.12.2026", _catalog(), now, origin_text="focsani", destination_text="focsani"
        )
    assert exc2.value.field == "route"


def test_weekend_and_relative_dates():
    # Wednesday 2026-12-23
    sat, sun = upcoming_weekend(date(2026, 12, 23))
    assert (sat, sun) == (date(2026, 12, 26), date(2026, 12, 27))
    # Saturday 2026-12-26
    assert upcoming_weekend(date(2026, 12, 26)) == (date(2026, 12, 26), date(2026, 12, 27))
    # Sunday 2026-12-27
    assert upcoming_weekend(date(2026, 12, 27)) == (date(2026, 12, 27), date(2026, 12, 27))

    now_wed = datetime(2026, 12, 23, 9, 0, tzinfo=BUCHAREST_TZ)
    assert parse_date_text("azi", now_wed)[0] == date(2026, 12, 23)
    assert parse_date_text("mâine", now_wed)[0] == date(2026, 12, 24)
    assert parse_date_text("poimâine", now_wed)[0] == date(2026, 12, 25)
    assert parse_date_text("weekendul acesta", now_wed)[0] == date(2026, 12, 26)
    assert parse_date_text("sâmbătă", now_wed)[0] == date(2026, 12, 26)
    assert parse_date_text("duminică", now_wed)[0] == date(2026, 12, 27)


def test_date_window_bounds():
    now = datetime(2026, 12, 26, 12, 0, tzinfo=BUCHAREST_TZ)
    with pytest.raises(InputError):
        parse_date_text("25.12.2026", now)
    with pytest.raises(InputError):
        parse_date_text("30.01.2027", now)  # > 29 days


def test_adapters_and_validation():
    assert normalize_operator("CFR Călători") == "cfr"
    assert normalize_operator("tfc") == "transferoviar"
    assert normalize_operator("Regio Călători") == "regio"

    reg = create_registry()
    cfr = reg["cfr"]
    assert isinstance(cfr, CfrAdapter)
    assert cfr.implemented is True
    assert cfr.normalize_discount("Elev / gratuitate") == "elev"
    cfr.validate_options(2, "elev", 2)

    with pytest.raises(InputError) as exc:
        cfr.validate_options(1, "elev", 1)
    assert exc.value.field == "travel_class"

    tfc = reg["transferoviar"]
    assert isinstance(tfc, TransferoviarAdapter)
    assert tfc.implemented is False
    with pytest.raises(InputError):
        tfc.validate_options(2, "elev", 1)

    regio = reg["regio"]
    assert isinstance(regio, RegioAdapter)
    assert regio.implemented is False
    with pytest.raises(InputError):
        regio.validate_options(2, "elev", 1)
