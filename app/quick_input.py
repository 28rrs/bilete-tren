from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from .stations import Station, StationCatalog, StationError, resolve_route

MAX_ADVANCE_DAYS = 29
_TRAIN_CATEGORIES = ("IRN", "IR", "RE", "RG", "ICN", "IC", "IA", "IN", "EC", "EN", "CN", "R", "T", "G")
_TRAIN_FIELD_RE = re.compile(
    r"^\s*(" + "|".join(_TRAIN_CATEGORIES) + r")?\s*[-.]?\s*(\d{1,5})\s*$", re.IGNORECASE
)
_TRAIN_IN_QUERY_RE = re.compile(
    r"(?i)(?<![A-Za-z0-9])(" + "|".join(_TRAIN_CATEGORIES) + r")\s*[-.]?\s*(\d{1,5})(?![0-9])"
)
_BARE_NUMBER_RE = re.compile(r"(?<![A-Za-z0-9])(\d{3,5})(?![0-9])")
_ISO_DATE_RE = re.compile(r"(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)")
_DOTTED_DATE_RE = re.compile(r"(?<!\d)(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?(?!\d)")
_SPACED_DATE_RE = re.compile(r"(?<!\d)(\d{1,2})\s+(\d{1,2})\s+(\d{4})(?!\d)")
_RELATIVE_DATE_RE = re.compile(
    r"(?i)\b(weekend[- ]?ul\s+acesta|weekend|azi|ast[ăa]zi|m[âa]ine|poim[âa]ine|s[âa]mb[ăa]t[ăa]|duminic[ăa]|today|tomorrow)\b"
)
_OPERATOR_HINT_RE = re.compile(r"(?i)\b(cfr\s+c[ăa]l[ăa]tori|cfr)\b")
_CLASS_HINT_RE = re.compile(r"(?i)\b(clasa\s+a\s+2[- ]?a|clasa\s+2|cl\.?\s*2)\b")
_DISCOUNT_HINT_RE = re.compile(r"(?i)\b(elev(?:i)?\s*/\s*gratuitate|gratuitate|gratuit|elevi|elev)\b")

_OPERATOR_NAMES = {
    "cfr": "CFR Călători",
    "transferoviar": "Transferoviar Călători",
    "regio": "Regio Călători",
}


class InputError(ValueError):
    def __init__(self, message: str, field: str | None = None, suggestions: list[str] | None = None):
        super().__init__(message)
        self.message = message
        self.field = field
        self.suggestions = suggestions or []


@dataclass(frozen=True)
class TrainSpec:
    category: str
    number: str
    label: str

    def to_dict(self) -> dict:
        return {"category": self.category, "number": self.number, "label": self.label}


@dataclass(frozen=True)
class SearchSpec:
    train: TrainSpec
    origin: Station
    destination: Station
    travel_date: date
    date_display: str
    day_offset: int
    warnings: list[str] = field(default_factory=list)
    operator: str = "cfr"
    operator_name: str = "CFR Călători"
    travel_class: int = 2
    discount: str = "elev"

    def to_dict(self) -> dict:
        return {
            "train": self.train.to_dict(),
            "route": {
                "from": {"name": self.origin.name, "slug": self.origin.slug},
                "to": {"name": self.destination.name, "slug": self.destination.slug},
            },
            "date": {
                "iso": self.travel_date.isoformat(),
                "display": self.date_display,
                "day_offset": self.day_offset,
            },
            "warnings": list(self.warnings),
            "operator": self.operator,
            "operator_name": self.operator_name,
            "travel_class": self.travel_class,
            "discount": self.discount,
        }


def local_now(now: datetime | None = None) -> datetime:
    if now is not None:
        return now
    from .config import BUCHAREST_TZ

    return datetime.now(BUCHAREST_TZ)


def today_for(now: datetime | None = None) -> date:
    return local_now(now).date()


def format_ro_date(value: date) -> str:
    return value.strftime("%d.%m.%Y")


def upcoming_weekend(today: date) -> tuple[date, date]:
    """Return (saturday, sunday) for the current/upcoming weekend."""
    weekday = today.weekday()  # Mon=0 .. Sun=6
    if weekday < 5:
        saturday = today + timedelta(days=5 - weekday)
        sunday = saturday + timedelta(days=1)
        return saturday, sunday
    if weekday == 5:
        return today, today + timedelta(days=1)
    # Sunday: keep target = today (Sunday) for both tuple entries callers read.
    return today, today


def parse_train_text(text: str) -> TrainSpec:
    if not isinstance(text, str) or not text.strip():
        raise InputError("Completează numărul trenului (de exemplu „R 18401”).", field="train")
    m = _TRAIN_FIELD_RE.match(text)
    if not m:
        raise InputError("Numărul trenului nu are un format valid. Scrie-l ca „R 18401” sau „IR 1734”.", field="train")
    category = (m.group(1) or "").upper()
    number = str(int(m.group(2)))
    if number == "0":
        raise InputError("Numărul trenului nu poate fi 0.", field="train")
    label = f"{category} {number}".strip()
    return TrainSpec(category=category, number=number, label=label)


def _build_date(year: int, month: int, day: int, raw: str) -> date:
    try:
        return date(year, month, day)
    except ValueError as exc:
        raise InputError(f"Data „{raw}” nu există în calendar. Folosește formatul ZZ.LL.AAAA.", field="date") from exc


def parse_date_text(text: str | None, now: datetime | None = None) -> tuple[date, list[str]]:
    today = today_for(now)
    warnings: list[str] = []
    raw = (text or "").strip()
    if not raw:
        chosen = today + timedelta(days=1)
        warnings.append(f"Data nu a fost completată; am ales mâine, {format_ro_date(chosen)}.")
        return _validate_window(chosen, today), warnings

    folded = " ".join(raw.lower().replace("ă", "a").replace("â", "a").replace("î", "i").split())
    relative = {
        "azi": 0,
        "astazi": 0,
        "today": 0,
        "maine": 1,
        "tomorrow": 1,
        "poimaine": 2,
    }
    if folded in relative:
        return _validate_window(today + timedelta(days=relative[folded]), today), warnings

    if folded in {"weekend", "weekendul acesta", "weekend-ul acesta"}:
        sat, _sun = upcoming_weekend(today)
        return _validate_window(sat, today), warnings

    if folded == "sambata":
        delta = (5 - today.weekday()) % 7
        return _validate_window(today + timedelta(days=delta), today), warnings

    if folded == "duminica":
        delta = (6 - today.weekday()) % 7
        return _validate_window(today + timedelta(days=delta), today), warnings

    m = _ISO_DATE_RE.fullmatch(raw.strip())
    if m:
        chosen = _build_date(int(m.group(1)), int(m.group(2)), int(m.group(3)), raw)
        return _validate_window(chosen, today), warnings

    m = _SPACED_DATE_RE.fullmatch(raw.strip())
    if m:
        chosen = _build_date(int(m.group(3)), int(m.group(2)), int(m.group(1)), raw)
        return _validate_window(chosen, today), warnings

    m = _DOTTED_DATE_RE.fullmatch(raw.strip())
    if m:
        day, month = int(m.group(1)), int(m.group(2))
        if m.group(3):
            year = int(m.group(3))
        else:
            year = today.year
            candidate = _build_date(year, month, day, raw)
            if candidate < today:
                year += 1
        chosen = _build_date(year, month, day, raw)
        return _validate_window(chosen, today), warnings

    raise InputError(
        "Data nu are un format valid. Scrie „azi”, „mâine”, „weekendul acesta” sau o dată de forma ZZ.LL.AAAA.",
        field="date",
    )


def _validate_window(chosen: date, today: date) -> date:
    max_date = today + timedelta(days=MAX_ADVANCE_DAYS)
    if chosen < today:
        raise InputError(
            f"Data {format_ro_date(chosen)} este în trecut. Alege o dată de azi ({format_ro_date(today)}) încolo.",
            field="date",
        )
    if chosen > max_date:
        raise InputError(
            f"CFR permite căutarea doar pentru următoarele {MAX_ADVANCE_DAYS} de zile "
            f"(până la {format_ro_date(max_date)}).",
            field="date",
        )
    return chosen


def _make_spec(
    train: TrainSpec,
    origin: Station,
    destination: Station,
    chosen: date,
    today: date,
    warnings: list[str] | None = None,
    *,
    operator: str = "cfr",
    travel_class: int = 2,
    discount: str = "elev",
) -> SearchSpec:
    return SearchSpec(
        train=train,
        origin=origin,
        destination=destination,
        travel_date=chosen,
        date_display=format_ro_date(chosen),
        day_offset=(chosen - today).days,
        warnings=list(warnings or []),
        operator=operator,
        operator_name=_OPERATOR_NAMES.get(operator, operator),
        travel_class=travel_class,
        discount=discount,
    )


def search_from_fields(
    train_text: str | None,
    route_text: str | None,
    date_text: str | None,
    catalog: StationCatalog,
    now: datetime | None = None,
    *,
    origin_text: str | None = None,
    destination_text: str | None = None,
    operator: str = "cfr",
    travel_class: int = 2,
    discount: str = "elev",
) -> SearchSpec:
    train = parse_train_text(train_text or "")
    has_origin = bool((origin_text or "").strip())
    has_dest = bool((destination_text or "").strip())
    if has_origin or has_dest:
        if not has_origin:
            raise InputError("Completează stația de plecare.", field="origin")
        if not has_dest:
            raise InputError("Completează stația de sosire.", field="destination")
        try:
            origin = catalog.resolve(origin_text or "")
        except StationError as exc:
            raise InputError(exc.message, field="origin", suggestions=exc.suggestions) from exc
        try:
            destination = catalog.resolve(destination_text or "")
        except StationError as exc:
            raise InputError(exc.message, field="destination", suggestions=exc.suggestions) from exc
        if origin.name == destination.name:
            raise InputError("Stația de plecare și cea de sosire trebuie să fie diferite.", field="route")
    else:
        try:
            origin, destination = resolve_route(catalog, route_text or "")
        except StationError as exc:
            raise InputError(exc.message, field="route", suggestions=exc.suggestions) from exc
    chosen, warnings = parse_date_text(date_text, now)
    today = today_for(now)
    return _make_spec(
        train,
        origin,
        destination,
        chosen,
        today,
        warnings,
        operator=operator,
        travel_class=travel_class,
        discount=discount,
    )


def search_from_query(
    query: str,
    catalog: StationCatalog,
    now: datetime | None = None,
    *,
    operator: str = "cfr",
    travel_class: int = 2,
    discount: str = "elev",
) -> SearchSpec:
    if not isinstance(query, str) or not query.strip():
        raise InputError("Scrie comanda, de exemplu „r18401, rm sarat - focsani, 27.12.2026”.")
    working = query.strip()
    masked = list(working)
    date_text: str | None = None

    # 1) Absolute date (ISO, dotted, or spaced numeric), then relative words.
    date_span: tuple[int, int] | None = None
    for regex in (_ISO_DATE_RE, _DOTTED_DATE_RE, _SPACED_DATE_RE):
        m = regex.search(working)
        if m and date_span is None:
            date_span = m.span()
            date_text = m.group(0)
            for pos in range(m.start(), m.end()):
                masked[pos] = " "
            break
    if date_text is None:
        m = _RELATIVE_DATE_RE.search(working)
        if m:
            date_text = m.group(0)
            date_span = m.span()
            for pos in range(m.start(), m.end()):
                masked[pos] = " "

    cleaned = "".join(masked)

    # 2) Train token with category (R 18401, r18401, IR1734...).
    train_spec: TrainSpec | None = None
    m = _TRAIN_IN_QUERY_RE.search(cleaned)
    if m:
        train_spec = parse_train_text(f"{m.group(1)}{m.group(2)}")
        for pos in range(m.start(), m.end()):
            masked[pos] = " "
        cleaned = "".join(masked)
    else:
        # Number-only train, e.g. "18401, rm sarat - focsani". Dates were already masked out.
        m = _BARE_NUMBER_RE.search(cleaned)
        if m:
            train_spec = parse_train_text(m.group(1))
            for pos in range(m.start(), m.end()):
                masked[pos] = " "
            cleaned = "".join(masked)

    if train_spec is None:
        raise InputError(
            "Nu am găsit numărul trenului. Scrie-l ca „R 18401” sau „IR 1734”, de exemplu: "
            "„r18401, rm sarat - focsani, 27.12.2026”.",
            field="train",
        )

    # 2.5) Strip optional operator, class, and discount hints so they don't break route parsing.
    for hint_re in (_OPERATOR_HINT_RE, _CLASS_HINT_RE, _DISCOUNT_HINT_RE):
        cleaned = hint_re.sub(" ", cleaned)

    # 3) Remaining text is the route; strip separators and filler words.
    route_text = cleaned
    route_text = re.sub(r"[|;,\n\r\t]+", " ", route_text)
    route_text = re.sub(r"\s+", " ", route_text).strip()
    route_text = route_text.strip("-–— ").strip()
    if not route_text:
        raise InputError(
            "Nu am găsit ruta. Adaugă stațiile, de exemplu „rm sarat - focsani”.",
            field="route",
        )

    try:
        origin, destination = resolve_route(catalog, route_text)
    except StationError as exc:
        raise InputError(exc.message, field="route", suggestions=exc.suggestions) from exc

    chosen, warnings = parse_date_text(date_text, now)
    if date_span is not None and date_text is not None:
        warnings = [w for w in warnings if "nu a fost completată" not in w]
    today = today_for(now)
    return _make_spec(
        train_spec,
        origin,
        destination,
        chosen,
        today,
        warnings,
        operator=operator,
        travel_class=travel_class,
        discount=discount,
    )
