from __future__ import annotations

import hashlib
import hmac
import re
import threading
from dataclasses import dataclass, replace
from datetime import date
from pathlib import Path

from .utils import atomic_write_text


class BeneficiaryError(ValueError):
    """Safe error for beneficiary files. Messages never contain raw IDs/CNPs."""

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


@dataclass(frozen=True)
class Beneficiary:
    id: str
    cnp: str
    label: str
    first_name: str = ""
    last_name: str = ""
    is_default: bool = False


@dataclass(frozen=True)
class PublicBeneficiary:
    ref: str
    label: str
    masked_id: str
    masked_cnp: str
    first_name: str = ""
    last_name: str = ""
    is_default: bool = False

    def to_dict(self) -> dict:
        return {
            "ref": self.ref,
            "label": self.label,
            "masked_id": self.masked_id,
            "masked_cnp": self.masked_cnp,
            "first_name": self.first_name,
            "last_name": self.last_name,
            "is_default": self.is_default,
        }


_CNP_CONTROL_KEY = "279146358279"
_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{3,19}$")
_LABEL_FORBIDDEN_RE = re.compile(r"[\x00-\x1f\x7f<>]")
_META_KEY_RE = re.compile(r"^(nume|last_name|prenume|first_name|default|implicit|primary)\s*=\s*(.*)$", re.IGNORECASE)
_TRUTHY = {"1", "true", "da", "yes"}
_FALSY = {"0", "false", "nu", "no"}


def cnp_is_valid(value: str) -> bool:
    if not isinstance(value, str) or not re.fullmatch(r"[1-9]\d{12}", value):
        return False
    # Basic date sanity (month/day).
    month, day = int(value[3:5]), int(value[5:7])
    year = int(value[1:3])
    if not (1 <= month <= 12 and 1 <= day <= 31):
        return False
    # Accurate Romanian CNP century rules:
    # 1, 2 -> 1900-1999 | 3, 4 -> 1800-1899 | 5, 6 -> 2000-2099 | 7, 8, 9 -> residents/foreigners
    first_digit = value[0]
    if first_digit in "12":
        century: int | None = 1900
    elif first_digit in "34":
        century = 1800
    elif first_digit in "56":
        century = 2000
    else:
        century = None
    if century is not None:
        try:
            date(century + year, month, day)
        except ValueError:
            return False
    total = sum(int(a) * int(b) for a, b in zip(value[:12], _CNP_CONTROL_KEY)) % 11
    check = 1 if total == 10 else total
    return check == int(value[12])


def normalize_label(raw: str | None, auto_index: int | None = None) -> str:
    label = " ".join((raw or "").split())
    if not label:
        if auto_index is None:
            raise BeneficiaryError("Adaugă o etichetă (numele elevului) pentru a ști cui aparține legitimația.")
        return f"Elev {auto_index}"
    if _LABEL_FORBIDDEN_RE.search(label):
        raise BeneficiaryError("Eticheta conține caractere nepermise. Folosește litere, cifre și semne simple.")
    if len(label) > 60:
        label = label[:60].rstrip()
    return label


def normalize_person_name(raw: str | None, field_label: str) -> str:
    value = " ".join((raw or "").split())
    if not value:
        return ""
    if _LABEL_FORBIDDEN_RE.search(value):
        raise BeneficiaryError(f"{field_label} conține caractere nepermise.")
    if len(value) > 60:
        raise BeneficiaryError(f"{field_label} nu poate depăși 60 de caractere.")
    return value


def mask_value(value: str) -> str:
    if len(value) <= 2:
        return "•" * len(value)
    keep = 2 if len(value) >= 6 else 1
    return value[0] + "•" * max(1, len(value) - 1 - keep) + value[-keep:]


def mask_id(value: str) -> str:
    return mask_value(value)


def mask_cnp(value: str) -> str:
    return mask_value(value)


def _clean_line(line: str) -> str:
    return line.replace("\ufeff", "").strip()


def _split_inline_comment(line: str) -> tuple[str, str | None]:
    if "#" not in line:
        return line.strip(), None
    value, comment = line.split("#", 1)
    comment = " ".join(comment.split()) or None
    return value.strip(), comment


def _parse_header_metadata(raw_header: str | None) -> tuple[str | None, str, str, bool]:
    """Parse '# Label | nume=Popescu | prenume=Maria | default=1'."""
    if not raw_header:
        return None, "", "", False
    parts = [p.strip() for p in raw_header.split("|")]
    label_parts: list[str] = []
    first_name = ""
    last_name = ""
    is_default = False
    for part in parts:
        if not part:
            continue
        m = _META_KEY_RE.match(part)
        if m:
            key = m.group(1).lower()
            val = m.group(2).strip()
            if key in {"nume", "last_name"}:
                last_name = normalize_person_name(val, "Numele")
            elif key in {"prenume", "first_name"}:
                first_name = normalize_person_name(val, "Prenumele")
            elif key in {"default", "implicit", "primary"}:
                low = val.lower()
                if low in _TRUTHY:
                    is_default = True
                elif low in _FALSY:
                    is_default = False
                else:
                    raise BeneficiaryError("Valoare invalidă pentru câmpul default din cfr.txt (folosește 1 sau 0).")
        else:
            label_parts.append(part)
    label = " ".join(label_parts).strip() or None
    return label, first_name, last_name, is_default


def parse_text(text: str) -> list[Beneficiary]:
    """Parse cfr.txt content.

    Accepted shape:
        # Elev Ion Popescu | nume=Popescu | prenume=Ion | default=1
        1234567
        5010101123456
        # Elev Maria Popescu
        7654321
        6010101123456

    The legacy two-line file (ID then CNP) is valid as-is. Inline comments are
    allowed; an inline comment on the ID line acts as that pair's label.
    """
    entries: list[Beneficiary] = []
    pending_label_parts: list[str] = []
    pending_inline_label: str | None = None
    current_id: str | None = None
    awaiting_cnp = False
    seen_ids: set[str] = set()
    seen_cnps: set[str] = set()
    lines = text.splitlines()

    for line_no, raw_line in enumerate(lines, start=1):
        line = _clean_line(raw_line)
        if not line:
            continue

        if line.startswith("#"):
            if awaiting_cnp:
                raise BeneficiaryError(
                    f"Linia {line_no}: comentariul nu poate sta între ID și CNP. Pune eticheta înaintea perechii."
                )
            label_text = " ".join(line.lstrip("#").split())
            if label_text:
                pending_label_parts.append(label_text)
            continue

        if awaiting_cnp:
            value, _ = _split_inline_comment(line)
            if not cnp_is_valid(value):
                raise BeneficiaryError(
                    f"Linia {line_no}: CNP invalid. Este nevoie de 13 cifre cu cifră de control corectă."
                )
            if value in seen_cnps:
                raise BeneficiaryError(f"Linia {line_no}: acest CNP apare deja în fișier.")
            seen_cnps.add(value)
            assert current_id is not None
            raw_header = pending_inline_label or " ".join(pending_label_parts) or None
            label_source, first_name, last_name, is_default = _parse_header_metadata(raw_header)
            entries.append(
                Beneficiary(
                    id=current_id,
                    cnp=value,
                    label=normalize_label(label_source, auto_index=len(entries) + 1),
                    first_name=first_name,
                    last_name=last_name,
                    is_default=is_default,
                )
            )
            current_id = None
            awaiting_cnp = False
            pending_label_parts = []
            pending_inline_label = None
            continue

        value, inline_comment = _split_inline_comment(line)
        if not _ID_RE.fullmatch(value):
            raise BeneficiaryError(
                f"Linia {line_no}: ID invalid. Sunt acceptate 4–20 caractere, litere, cifre sau cratimă, fără spații."
            )
        if value in seen_ids:
            raise BeneficiaryError(f"Linia {line_no}: acest ID apare deja în fișier.")
        if value.isdigit() and len(value) < 5:
            raise BeneficiaryError(
                f"Linia {line_no}: ID-ul pare prea scurt. Verifică numărul legitimației de elev."
            )
        seen_ids.add(value)
        current_id = value
        awaiting_cnp = True
        pending_inline_label = " ".join(inline_comment.split()) if inline_comment else None

    if awaiting_cnp:
        raise BeneficiaryError("Fișierul cfr.txt are un ID fără CNP la final.")

    # Ensure at most one entry is explicitly marked default (keep the first one found).
    default_seen = False
    normalized: list[Beneficiary] = []
    for entry in entries:
        if entry.is_default:
            if default_seen:
                entry = replace(entry, is_default=False)
            else:
                default_seen = True
        normalized.append(entry)
    return normalized


def serialize_entries(entries: list[Beneficiary]) -> str:
    lines: list[str] = []
    for entry in entries:
        header = entry.label
        meta_parts: list[str] = []
        if entry.last_name:
            meta_parts.append(f"nume={entry.last_name}")
        if entry.first_name:
            meta_parts.append(f"prenume={entry.first_name}")
        if entry.is_default:
            meta_parts.append("default=1")
        if meta_parts:
            header = f"{header} | " + " | ".join(meta_parts)
        lines.append(f"# {header}")
        lines.append(entry.id)
        lines.append(entry.cnp)
    return "\n".join(lines) + ("\n" if lines else "")


class BeneficiaryStore:
    def __init__(self, path: Path, secret: bytes):
        self.path = Path(path)
        self._secret = secret
        self._lock = threading.RLock()
        self.path.parent.mkdir(parents=True, exist_ok=True)

    def _read_raw(self) -> str | None:
        if not self.path.exists():
            return None
        data = self.path.read_bytes()
        try:
            return data.decode("utf-8-sig")
        except UnicodeDecodeError:
            try:
                return data.decode("cp1250")
            except UnicodeDecodeError as exc:
                raise BeneficiaryError("Fișierul cfr.txt nu este text UTF-8 valid.") from exc

    def read_entries(self) -> list[Beneficiary]:
        raw = self._read_raw()
        if raw is None:
            return []
        return parse_text(raw)

    def _ref_for(self, entry: Beneficiary) -> str:
        digest = hmac.new(
            self._secret, f"{entry.id}\x00{entry.cnp}".encode("utf-8"), hashlib.sha256
        ).hexdigest()
        return digest[:12]

    def _effective_default_index(self, entries: list[Beneficiary]) -> int:
        for idx, entry in enumerate(entries):
            if entry.is_default:
                return idx
        return 0

    def public_list(self) -> dict:
        file_exists = self.path.exists()
        try:
            entries = self.read_entries()
        except BeneficiaryError as exc:
            return {
                "file_exists": file_exists,
                "beneficiaries": [],
                "error": exc.message,
            }
        default_idx = self._effective_default_index(entries) if entries else -1
        return {
            "file_exists": file_exists,
            "beneficiaries": [
                self._public(entry, is_default=(idx == default_idx)) for idx, entry in enumerate(entries)
            ],
            "error": None,
        }

    def _public(self, entry: Beneficiary, *, is_default: bool | None = None) -> dict:
        return PublicBeneficiary(
            ref=self._ref_for(entry),
            label=entry.label,
            masked_id=mask_id(entry.id),
            masked_cnp=mask_cnp(entry.cnp),
            first_name=entry.first_name,
            last_name=entry.last_name,
            is_default=entry.is_default if is_default is None else is_default,
        ).to_dict()

    def _public_entries(self, entries: list[Beneficiary]) -> list[dict]:
        default_idx = self._effective_default_index(entries) if entries else -1
        return [self._public(e, is_default=(idx == default_idx)) for idx, e in enumerate(entries)]

    def validate_new(
        self,
        id_value,
        cnp_value,
        label_value,
        first_name: str = "",
        last_name: str = "",
    ) -> tuple[str, str, str, str, str]:
        if not isinstance(id_value, str) or not isinstance(cnp_value, str):
            raise BeneficiaryError("ID-ul și CNP-ul trebuie completate.")
        id_clean = id_value.strip()
        cnp_clean = cnp_value.strip()
        if not _ID_RE.fullmatch(id_clean) or (id_clean.isdigit() and len(id_clean) < 5):
            raise BeneficiaryError(
                "ID invalid: folosește numărul legitimației (4–20 caractere, litere, cifre sau cratimă, fără spații)."
            )
        if not cnp_is_valid(cnp_clean):
            raise BeneficiaryError("CNP invalid: verifică cele 13 cifre.")
        label_clean = normalize_label(label_value if isinstance(label_value, str) else None)
        first_clean = normalize_person_name(first_name if isinstance(first_name, str) else "", "Prenumele")
        last_clean = normalize_person_name(last_name if isinstance(last_name, str) else "", "Numele")
        return id_clean, cnp_clean, label_clean, first_clean, last_clean

    def add(
        self,
        id_value,
        cnp_value,
        label_value,
        first_name: str = "",
        last_name: str = "",
        is_default: bool = False,
    ) -> list[dict]:
        id_clean, cnp_clean, label_clean, first_clean, last_clean = self.validate_new(
            id_value, cnp_value, label_value, first_name=first_name, last_name=last_name
        )
        with self._lock:
            existing = self.read_entries() if self.path.exists() else []
            if len(existing) >= 12:
                raise BeneficiaryError("Poți salva maximum 12 elevi (cât permite o comandă CFR).")
            if any(e.id == id_clean for e in existing) or any(e.cnp == cnp_clean for e in existing):
                raise BeneficiaryError("Această legitimație sau acest CNP există deja în cfr.txt.")
            if is_default:
                existing = [replace(e, is_default=False) for e in existing]
            entries = existing + [
                Beneficiary(
                    id=id_clean,
                    cnp=cnp_clean,
                    label=label_clean,
                    first_name=first_clean,
                    last_name=last_clean,
                    is_default=bool(is_default),
                )
            ]
            atomic_write_text(self.path, serialize_entries(entries))
            return self._public_entries(entries)

    def update(
        self,
        ref: str,
        *,
        label: str | None = None,
        first_name: str | None = None,
        last_name: str | None = None,
        id_value: str | None = None,
        cnp_value: str | None = None,
        is_default: bool | None = None,
    ) -> tuple[str, list[dict]]:
        if not isinstance(ref, str) or not re.fullmatch(r"[0-9a-f]{12}", ref):
            raise BeneficiaryError("Referința beneficiarului nu este validă.")
        with self._lock:
            if not self.path.exists():
                raise BeneficiaryError("Fișierul cfr.txt nu există.")
            existing = self.read_entries()
            target_idx = next((i for i, e in enumerate(existing) if self._ref_for(e) == ref), None)
            if target_idx is None:
                raise BeneficiaryError("Beneficiarul nu a fost găsit. Reîncarcă lista.")

            current = existing[target_idx]
            new_id = current.id if id_value is None else id_value.strip()
            new_cnp = current.cnp if cnp_value is None else cnp_value.strip()
            new_label = current.label if label is None else label
            new_first = current.first_name if first_name is None else first_name
            new_last = current.last_name if last_name is None else last_name
            id_clean, cnp_clean, label_clean, first_clean, last_clean = self.validate_new(
                new_id, new_cnp, new_label, first_name=new_first, last_name=new_last
            )

            for idx, other in enumerate(existing):
                if idx == target_idx:
                    continue
                if other.id == id_clean or other.cnp == cnp_clean:
                    raise BeneficiaryError("Această legitimație sau acest CNP aparține deja altui elev din cfr.txt.")

            new_default = current.is_default if is_default is None else bool(is_default)
            updated_entry = Beneficiary(
                id=id_clean,
                cnp=cnp_clean,
                label=label_clean,
                first_name=first_clean,
                last_name=last_clean,
                is_default=new_default,
            )

            updated_list: list[Beneficiary] = []
            for idx, entry in enumerate(existing):
                if idx == target_idx:
                    updated_list.append(updated_entry)
                elif new_default:
                    updated_list.append(replace(entry, is_default=False))
                else:
                    updated_list.append(entry)

            atomic_write_text(self.path, serialize_entries(updated_list))
            return self._ref_for(updated_entry), self._public_entries(updated_list)

    def remove(self, ref: str) -> list[dict]:
        if not isinstance(ref, str) or not re.fullmatch(r"[0-9a-f]{12}", ref):
            raise BeneficiaryError("Referința beneficiarului nu este validă.")
        with self._lock:
            if not self.path.exists():
                raise BeneficiaryError("Fișierul cfr.txt nu există.")
            existing = self.read_entries()
            kept = [e for e in existing if self._ref_for(e) != ref]
            if len(kept) == len(existing):
                raise BeneficiaryError("Beneficiarul nu a fost găsit. Reîncarcă lista.")
            atomic_write_text(self.path, serialize_entries(kept))
            return self._public_entries(kept)

    def select_for_job(self, refs: list[str]) -> list[Beneficiary]:
        """Resolve refs against the file as it is RIGHT NOW (reload on use)."""
        if not self.path.exists():
            raise BeneficiaryError("Fișierul cfr.txt nu există. Adaugă cel puțin un elev.")
        entries = self.read_entries()
        if not entries:
            raise BeneficiaryError("Fișierul cfr.txt nu conține beneficiari.")
        if not isinstance(refs, list) or not refs:
            raise BeneficiaryError("Selectează cel puțin un elev pentru comandă.")
        if refs == ["default"]:
            return [entries[self._effective_default_index(entries)]]
        if refs == ["all"]:
            return entries[:12]
        if len(refs) > 12:
            raise BeneficiaryError("Poți include maximum 12 elevi într-o comandă.")
        by_ref = {self._ref_for(entry): entry for entry in entries}
        selected: list[Beneficiary] = []
        seen_refs: set[str] = set()
        for ref in refs:
            if not isinstance(ref, str) or ref not in by_ref:
                raise BeneficiaryError("Unul dintre elevii selectați nu mai există în cfr.txt. Reîncarcă lista.")
            if ref in seen_refs:
                raise BeneficiaryError("Același elev a fost selectat de mai multe ori.")
            seen_refs.add(ref)
            selected.append(by_ref[ref])
        return selected
