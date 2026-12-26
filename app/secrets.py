from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import beneficiaries as ben
from .config import Settings

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_OPERATOR_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\-/]{3,23}$")
_LOGIN_KEY_RE = re.compile(
    r"^(?:login(?:\s+https?://\S+?)?|email|e-mail|user|username|utilizator)\s*:\s*(.+)$",
    re.IGNORECASE,
)
_PASSWORD_KEY_RE = re.compile(r"^(?:password|parola|pass)\s*:\s*(.+)$", re.IGNORECASE)
_CFR_URL_RE = re.compile(r"https?://[^\s:]*cfrcalatori\.ro[^\s:]*", re.IGNORECASE)
_DEFAULT_CFR_LOGIN_URL = "https://bilete.cfrcalatori.ro/"


@dataclass(frozen=True)
class CfrLoginCredentials:
    email: str
    password: str
    login_url: str = _DEFAULT_CFR_LOGIN_URL

    def __repr__(self) -> str:
        return (
            f"CfrLoginCredentials(email='{mask_email(self.email)}', "
            f"password='<REDACTED>', login_url='{self.login_url}')"
        )


@dataclass(frozen=True)
class SecretFileStatus:
    exists: bool
    valid: bool
    count: int
    error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "exists": self.exists,
            "valid": self.valid,
            "count": self.count,
            "error": self.error,
        }


@dataclass(frozen=True)
class LoginStatus:
    exists: bool
    valid: bool
    cfr_configured: bool
    cfr_masked_email: str | None = None
    transferoviar_has_password: bool = False
    regio_has_password: bool = False
    error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "exists": self.exists,
            "valid": self.valid,
            "cfr_configured": self.cfr_configured,
            "cfr_masked_email": self.cfr_masked_email,
            "transferoviar_has_password": self.transferoviar_has_password,
            "regio_has_password": self.regio_has_password,
            "error": self.error,
        }


def mask_email(email: str | None) -> str | None:
    if not email or "@" not in email:
        return None
    local, domain = email.split("@", 1)
    if len(local) <= 1:
        masked_local = "•"
    elif len(local) == 2:
        masked_local = local[0] + "•"
    else:
        masked_local = local[0] + "•" * min(5, len(local) - 2) + local[-1]
    return f"{masked_local}@{domain}"


def _read_text_safe(path: Path) -> str | None:
    if not path.exists():
        return None
    data = path.read_bytes()
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            return data.decode("cp1250")
        except UnicodeDecodeError as exc:
            raise ben.BeneficiaryError(f"Fișierul {path.name} nu este text UTF-8 valid.") from exc


def parse_operator_file(path: Path, operator: str) -> list[ben.Beneficiary]:
    """Parse and validate a beneficiary file for cfr, regio, or transferoviar.

    Never includes raw IDs or CNPs in raised errors.
    """
    raw = _read_text_safe(path)
    if raw is None:
        return []
    op = (operator or "").strip().lower()
    if op == "cfr":
        return ben.parse_text(raw)
    if op not in {"regio", "transferoviar"}:
        raise ben.BeneficiaryError("Operator necunoscut pentru fișierul de legitimații.")

    entries: list[ben.Beneficiary] = []
    pending_label_parts: list[str] = []
    pending_inline_label: str | None = None
    current_id: str | None = None
    awaiting_cnp = False
    seen_ids: set[str] = set()
    seen_cnps: set[str] = set()

    for line_no, raw_line in enumerate(raw.splitlines(), start=1):
        line = ben._clean_line(raw_line)
        if not line:
            continue
        if line.startswith("#"):
            if awaiting_cnp:
                raise ben.BeneficiaryError(
                    f"Linia {line_no}: comentariul nu poate sta între ID și CNP în {path.name}."
                )
            label_text = " ".join(line.lstrip("#").split())
            if label_text:
                pending_label_parts.append(label_text)
            continue

        if awaiting_cnp:
            value, _ = ben._split_inline_comment(line)
            if not ben.cnp_is_valid(value):
                raise ben.BeneficiaryError(
                    f"Linia {line_no}: CNP invalid în {path.name}. Este nevoie de 13 cifre cu cifră de control corectă."
                )
            if value in seen_cnps:
                raise ben.BeneficiaryError(f"Linia {line_no}: acest CNP apare deja în {path.name}.")
            seen_cnps.add(value)
            assert current_id is not None
            raw_header = pending_inline_label or " ".join(pending_label_parts) or None
            label_source, first_name, last_name, is_default = ben._parse_header_metadata(raw_header)
            entries.append(
                ben.Beneficiary(
                    id=current_id,
                    cnp=value,
                    label=ben.normalize_label(label_source, auto_index=len(entries) + 1),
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

        value, inline_comment = ben._split_inline_comment(line)
        if not _OPERATOR_ID_RE.fullmatch(value):
            raise ben.BeneficiaryError(
                f"Linia {line_no}: ID invalid în {path.name}. Sunt acceptate 4–24 caractere (litere, cifre, cratimă sau slash)."
            )
        if value in seen_ids:
            raise ben.BeneficiaryError(f"Linia {line_no}: acest ID apare deja în {path.name}.")
        seen_ids.add(value)
        current_id = value
        awaiting_cnp = True
        pending_inline_label = " ".join(inline_comment.split()) if inline_comment else None

    if awaiting_cnp:
        raise ben.BeneficiaryError(f"Fișierul {path.name} are un ID fără CNP la final.")
    if len(entries) > 12:
        raise ben.BeneficiaryError(f"Fișierul {path.name} depășește limita de 12 beneficiari.")
    return entries


def parse_login_file(path: Path) -> tuple[CfrLoginCredentials | None, LoginStatus]:
    """Parse login.txt for optional CFR single-attempt login credentials.

    Informational lines (e.g. 'mentionare: ...', notes about Regio/Transferoviar email)
    are safely ignored. Separate passwords for Transferoviar/Regio are not expected here.
    """
    if not path.exists():
        return None, LoginStatus(
            exists=False,
            valid=False,
            cfr_configured=False,
            error="Fișierul login.txt nu există.",
        )
    try:
        raw = _read_text_safe(path) or ""
    except ben.BeneficiaryError as exc:
        return None, LoginStatus(
            exists=True,
            valid=False,
            cfr_configured=False,
            error=exc.message,
        )

    cfr_email: str | None = None
    cfr_password: str | None = None
    cfr_login_url = _DEFAULT_CFR_LOGIN_URL
    fallback_email: str | None = None

    for raw_line in raw.splitlines():
        line = raw_line.replace("\ufeff", "").strip()
        if not line or line.startswith("#"):
            continue
        low = line.lower()
        if low.startswith(("mentionare", "nota", "note", "obs")):
            continue

        m_pw = _PASSWORD_KEY_RE.match(line)
        if m_pw:
            candidate = m_pw.group(1).strip()
            if candidate and cfr_password is None:
                cfr_password = candidate
            continue

        m_login = _LOGIN_KEY_RE.match(line)
        if m_login:
            value_part = m_login.group(1).strip()
            email_match = _EMAIL_RE.search(value_part)
            if email_match:
                url_match = _CFR_URL_RE.search(line)
                if url_match:
                    cfr_email = email_match.group(0)
                    cfr_login_url = url_match.group(0).rstrip(":/") + "/"
                elif "transferoviar" not in low and "regio" not in low and "reigo" not in low:
                    if fallback_email is None:
                        fallback_email = email_match.group(0)
            continue

    resolved_email = cfr_email or fallback_email
    if resolved_email and cfr_password:
        creds = CfrLoginCredentials(
            email=resolved_email,
            password=cfr_password,
            login_url=cfr_login_url,
        )
        return creds, LoginStatus(
            exists=True,
            valid=True,
            cfr_configured=True,
            cfr_masked_email=mask_email(resolved_email),
            transferoviar_has_password=False,
            regio_has_password=False,
            error=None,
        )

    if resolved_email and not cfr_password:
        return None, LoginStatus(
            exists=True,
            valid=False,
            cfr_configured=False,
            cfr_masked_email=mask_email(resolved_email),
            transferoviar_has_password=False,
            regio_has_password=False,
            error="Fișierul login.txt conține emailul CFR, dar lipsește parola.",
        )

    return None, LoginStatus(
        exists=True,
        valid=False,
        cfr_configured=False,
        cfr_masked_email=None,
        transferoviar_has_password=False,
        regio_has_password=False,
        error="Fișierul login.txt nu conține date complete pentru autentificarea CFR.",
    )


class SecretsManager:
    """Validate and expose safe status for all four local secret files."""

    def __init__(self, settings: Settings, beneficiary_store: ben.BeneficiaryStore):
        self.settings = settings
        self.beneficiary_store = beneficiary_store

    def _operator_status(self, path: Path, operator: str) -> SecretFileStatus:
        exists = path.exists()
        if not exists:
            return SecretFileStatus(
                exists=False,
                valid=False,
                count=0,
                error=f"Fișierul {path.name} nu există.",
            )
        try:
            entries = (
                self.beneficiary_store.read_entries()
                if operator == "cfr"
                else parse_operator_file(path, operator)
            )
        except ben.BeneficiaryError as exc:
            return SecretFileStatus(exists=True, valid=False, count=0, error=exc.message)
        if not entries:
            return SecretFileStatus(
                exists=True,
                valid=False,
                count=0,
                error=f"Fișierul {path.name} nu conține niciun beneficiar.",
            )
        return SecretFileStatus(exists=True, valid=True, count=len(entries), error=None)

    def public_status(self) -> dict[str, Any]:
        cfr = self._operator_status(self.settings.beneficiaries_file, "cfr")
        regio = self._operator_status(self.settings.regio_file, "regio")
        transferoviar = self._operator_status(self.settings.transferoviar_file, "transferoviar")
        _, login = parse_login_file(self.settings.login_file)
        return {
            "cfr": cfr.to_dict(),
            "regio": regio.to_dict(),
            "transferoviar": transferoviar.to_dict(),
            "login": login.to_dict(),
        }

    def get_cfr_login(self) -> CfrLoginCredentials | None:
        creds, _ = parse_login_file(self.settings.login_file)
        return creds
