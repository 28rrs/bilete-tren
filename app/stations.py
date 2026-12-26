from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path


class StationError(ValueError):
    """Safe, user-facing station resolution error."""

    def __init__(self, message: str, suggestions: list[str] | None = None):
        super().__init__(message)
        self.message = message
        self.suggestions = suggestions or []


@dataclass(frozen=True)
class Station:
    name: str
    slug: str
    important: bool


def fold_text(text: str) -> str:
    """Lowercase, strip Romanian diacritics and collapse punctuation to spaces."""
    if not isinstance(text, str):
        return ""
    # Explicit replacements are needed for a few glyphs that do not decompose.
    table = str.maketrans(
        {
            "ş": "s",
            "Ş": "S",
            "ţ": "t",
            "Ţ": "T",
            "ș": "s",
            "Ș": "S",
            "ț": "t",
            "Ț": "T",
            "ă": "a",
            "Ă": "A",
            "â": "a",
            "Â": "A",
            "î": "i",
            "Î": "I",
            "–": " ",
            "—": " ",
        }
    )
    text = text.translate(table)
    text = unicodedata.normalize("NFKD", text)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = text.lower()
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return " ".join(text.split())


def slugify_station(name: str) -> str:
    """Reproduce the slug built by the CFR search form (spaces -> hyphens, diacritics removed)."""
    table = str.maketrans(
        {
            "ş": "s",
            "Ş": "S",
            "ţ": "t",
            "Ţ": "T",
            "ș": "s",
            "Ș": "S",
            "ț": "t",
            "Ț": "T",
            "ă": "a",
            "Ă": "A",
            "â": "a",
            "Â": "A",
            "î": "i",
            "Î": "I",
        }
    )
    text = unicodedata.normalize("NFKD", name.translate(table))
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"\s+", "-", text.strip())


# Common ways people refer to stations in a hurry. Targets are checked against
# the official list when the catalogue is loaded; unknown targets are skipped.
_RAW_ALIASES: dict[str, tuple[str, ...]] = {
    "bucuresti": ("București Nord", "Bucuresti Nord"),
    "buc": ("București Nord", "Bucuresti Nord"),
    "bucuresti nord": ("București Nord", "Bucuresti Nord"),
    "buc nord": ("București Nord", "Bucuresti Nord"),
    "bucuresti-nord": ("București Nord", "Bucuresti Nord"),
    "cluj": ("Cluj Napoca",),
    "cluj napoca": ("Cluj Napoca",),
    "cluj-napoca": ("Cluj Napoca",),
    "timisoara": ("Timișoara Nord", "Timisoara Nord"),
    "timisoara nord": ("Timișoara Nord", "Timisoara Nord"),
    "rm sarat": ("Râmnicu Sărat",),
    "ramnicu sarat": ("Râmnicu Sărat",),
    "focsani": ("Focșani",),
    "iasi": ("Iași",),
    "brasov": ("Brașov",),
    "constanta": ("Constanța",),
    "craiova": ("Craiova",),
    "sibiu": ("Sibiu",),
    "arad": ("Arad",),
    "oradea": ("Oradea",),
    "bacau": ("Bacău",),
    "suceava": ("Suceava",),
    "galati": ("Galați",),
    "braila": ("Brăila",),
    "targu mures": ("Târgu Mureș",),
    "targoviste": ("Târgoviște",),
    "alba iulia": ("Alba Iulia",),
    "deva": ("Deva",),
    "miercurea ciuc": ("Miercurea Ciuc",),
    "sfantu gheorghe": ("Sfântu Gheorghe",),
    "baia mare": ("Baia Mare",),
    "satu mare": ("Satu Mare",),
    "botosani": ("Botoșani",),
    "piatra neamt": ("Piatra Neamț",),
    "roman": ("Roman",),
    "buzau": ("Buzău",),
    "fagaras": ("Făgăraș",),
    "predeal": ("Predeal",),
    "sinaia": ("Sinaia",),
    "busteni": ("Bușteni",),
    "campina": ("Câmpina",),
    "adjud": ("Adjud",),
    "pitesti": ("Pitești",),
    "ramnicu valcea": ("Râmnicu Vâlcea",),
    "targu jiu": ("Târgu Jiu",),
    "drobeta turnu severin": ("Drobeta Turnu Severin",),
    "alexandria": ("Alexandria",),
    "giurgiu": ("Giurgiu",),
    "tulcea oras": ("Tulcea Oraș", "Tulcea Oras"),
    "mangalia": ("Mangalia",),
    "petrosani": ("Petroșani",),
    "caransebes": ("Caransebeș",),
    "lugoj": ("Lugoj",),
    "sighisoara": ("Sighișoara",),
    "medias": ("Mediaș",),
    "blaj": ("Blaj",),
    "teius": ("Teiuș",),
    "dej": ("Dej",),
    "sighetu marmatiei": ("Sighetu Marmației",),
}


class StationCatalog:
    def __init__(self, stations_raw: list[dict]):
        self.stations: list[Station] = []
        for item in stations_raw:
            name = str(item["name"])
            self.stations.append(
                Station(name=name, slug=slugify_station(name), important=bool(item.get("important")))
            )
        self.by_name = {s.name: s for s in self.stations}
        self.by_folded: dict[str, list[Station]] = {}
        for st in self.stations:
            self.by_folded.setdefault(fold_text(st.name), []).append(st)
        self._folded_names = [fold_text(s.name) for s in self.stations]
        self._tokens = [fn.split() for fn in self._folded_names]
        self.aliases: dict[str, Station] = {}
        for alias, candidates in _RAW_ALIASES.items():
            target = next((self.by_name[c] for c in candidates if c in self.by_name), None)
            if target is not None:
                self.aliases[fold_text(alias)] = target

    def _suggest(self, stations: list[Station], limit: int = 5) -> list[str]:
        seen: set[str] = set()
        out: list[str] = []
        for st in sorted(stations, key=lambda s: (not s.important, len(s.name), s.name)):
            if st.name not in seen:
                seen.add(st.name)
                out.append(st.name)
        return out[:limit]

    def resolve(self, text: str) -> Station:
        if not isinstance(text, str) or not text.strip():
            raise StationError("Scrie numele stației.")
        raw = " ".join(text.split())
        folded = fold_text(raw)
        if not folded:
            raise StationError("Numele stației nu conține litere sau cifre.")

        if folded in self.aliases:
            return self.aliases[folded]

        exact = self.by_folded.get(folded, [])
        if len(exact) == 1:
            return exact[0]
        if len(exact) > 1:
            raise StationError(f"„{raw}” corespunde mai multor stații. Alege una dintre variante.", self._suggest(exact))

        q_tokens = folded.split()
        # Multi-word prefix matching: "rm sarat" -> "Râmnicu Sărat", "buc nord" -> "București Nord".
        # At least one token must match a whole word so that a full station-looking word
        # such as "turda" is not silently stretched to "Turdaș".
        if len(q_tokens) >= 2:
            prefix_hits: list[Station] = []
            for st, tokens in zip(self.stations, self._tokens):
                if len(tokens) < len(q_tokens):
                    continue
                if not all(st_tok.startswith(q_tok) for st_tok, q_tok in zip(tokens, q_tokens)):
                    continue
                if any(st_tok == q_tok for st_tok, q_tok in zip(tokens, q_tokens)):
                    prefix_hits.append(st)
            if len(prefix_hits) == 1:
                return prefix_hits[0]
            if len(prefix_hits) > 1:
                raise StationError(
                    f"„{raw}” se potrivește cu mai multe stații. Fii mai precis.",
                    self._suggest(prefix_hits),
                )

        # Single-word truncations of an important station ("focsan" -> "Focșani") are handy,
        # but only when the result is unique and important. Everything else goes to suggestions.
        if len(folded) >= 4:
            starts = [
                st
                for st, fn in zip(self.stations, self._folded_names)
                if fn.startswith(folded) or (fn.split()[0].startswith(folded) and len(fn.split()) > 1)
            ]
            important_starts = [st for st in starts if st.important]
            if len(important_starts) == 1 and len(starts) == 1:
                return important_starts[0]
            loose = [st for st in starts if st.important] or starts
            if loose:
                if len(loose) == 1:
                    raise StationError(
                        f"Nu am găsit stația „{raw}”. Ai vrut să spui „{loose[0].name}”?",
                        self._suggest(loose),
                    )
                raise StationError(
                    f"„{raw}” se potrivește cu mai multe stații. Alege una dintre variante.",
                    self._suggest(loose),
                )
        raise StationError(f"Nu am găsit stația „{raw}” în lista CFR.")


@lru_cache(maxsize=4)
def _load_catalog_cached(path_str: str, mtime_ns: int, size: int) -> StationCatalog:
    path = Path(path_str)
    raw = json.loads(path.read_text(encoding="utf-8"))
    return StationCatalog(raw)


def load_catalog(path: Path) -> StationCatalog:
    stat = path.stat()
    return _load_catalog_cached(str(path), stat.st_mtime_ns, stat.st_size)


def search_catalog(catalog: StationCatalog, query: str, limit: int = 8) -> list[Station]:
    """Return station suggestions ordered by: exact, starts-with, contains, important."""
    if not isinstance(query, str):
        return []
    folded = fold_text(query)
    if not folded:
        return []
    scored: list[tuple[int, int, int, str, Station]] = []
    for st in catalog.stations:
        fn = fold_text(st.name)
        if fn == folded:
            rank = 0
        elif fn.startswith(folded) or any(tok.startswith(folded) for tok in fn.split()):
            rank = 1
        elif folded in fn:
            rank = 2
        elif len(folded) >= 3 and all(tok.startswith(q) for tok, q in zip(fn.split(), folded.split())):
            rank = 3
        else:
            continue
        scored.append((rank, 0 if st.important else 1, len(st.name), st.name, st))
    scored.sort()
    return [item[4] for item in scored[: max(1, min(limit, 25))]]


def _route_split_candidates(text: str) -> list[tuple[str, str, int]]:
    """Return (left, right, preference) splits for arrows and hyphens."""
    candidates: list[tuple[str, str, int]] = []
    arrow_re = re.compile(r"\s*(?:->|→|=>|—|–|\bspre\b|\bla\b)\s*", re.IGNORECASE)
    for m in arrow_re.finditer(text):
        left, right = text[: m.start()].strip(), text[m.end() :].strip()
        if left and right:
            candidates.append((left, right, 30))
    # Spaced hyphen is the conventional separator and wins over in-name hyphens.
    for m in re.finditer(r"\s+-\s+|\s+–\s+|\s+—\s+", text):
        left, right = text[: m.start()].strip(), text[m.end() :].strip()
        if left and right:
            candidates.append((left, right, 25))
    # Compact hyphen / en dash fallback, e.g. "rm sarat-focsani" or "Cluj-Napoca-Bucuresti".
    for m in re.finditer(r"[-–—]", text):
        left, right = text[: m.start()].strip(" \t,;"), text[m.end() :].strip(" \t,;")
        if left and right:
            candidates.append((left, right, 10))
    # Space-only fallback is tried only if both sides resolve and no explicit delimiter worked.
    return candidates


def resolve_route(catalog: StationCatalog, text: str) -> tuple[Station, Station]:
    if not isinstance(text, str) or not text.strip():
        raise StationError("Scrie ruta, de exemplu „Râmnicu Sărat - Focșani”.")
    raw = " ".join(text.split())

    candidates = _route_split_candidates(raw)
    successes: list[tuple[int, int, Station, Station]] = []
    partial_errors: list[tuple[int, StationError]] = []
    for left, right, pref in candidates:
        try:
            a = catalog.resolve(left)
        except StationError as exc_a:
            try:
                b = catalog.resolve(right)
            except StationError:
                continue
            partial_errors.append((pref, exc_a))
            continue
        try:
            b = catalog.resolve(right)
        except StationError as exc_b:
            partial_errors.append((pref, exc_b))
            continue
        if a.name == b.name:
            raise StationError("Stația de plecare și cea de sosire trebuie să fie diferite.")
        # Prefer explicit separators; among equally preferred splits prefer longer left+right coverage.
        successes.append((pref, len(left) + len(right) + pref, a, b))

    if successes:
        successes.sort(key=lambda item: (item[0], item[1]), reverse=True)
        best_pref = successes[0][0]
        best_coverage = successes[0][1]
        top = [s for s in successes if s[0] == best_pref and s[1] == best_coverage]
        # Distinct station pairs with equal precedence are ambiguous.
        pairs = {(s[2].name, s[3].name) for s in top}
        if len(pairs) > 1:
            names: list[str] = []
            for _, _, a, b in top[:5]:
                names.append(f"{a.name} - {b.name}")
            raise StationError("Ruta poate fi citită în mai multe feluri. Scrie-o ca „Stație plecare - Stație sosire”.", names)
        return top[0][2], top[0][3]

    # If no split works, try to report the most useful partial error for a delimiter split.
    if partial_errors:
        partial_errors.sort(key=lambda item: item[0], reverse=True)
        raise partial_errors[0][1]

    # Last resort: two consecutive station names separated by spaces (e.g. "Cluj Napoca Bucuresti Nord").
    words = raw.split()
    space_successes: list[tuple[Station, Station]] = []
    for idx in range(1, len(words)):
        left, right = " ".join(words[:idx]), " ".join(words[idx:])
        try:
            a = catalog.resolve(left)
            b = catalog.resolve(right)
        except StationError:
            continue
        if a.name != b.name:
            space_successes.append((a, b))
    if len(space_successes) == 1:
        return space_successes[0]
    raise StationError("Nu am putut interpreta ruta. Scrie-o ca „Stație plecare - Stație sosire”.")
