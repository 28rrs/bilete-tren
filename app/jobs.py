from __future__ import annotations

import re
import secrets
import threading
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from .adapters.cfr import CFR_STEP_ERRORS, PRICE_NONZERO_MESSAGE
from .config import BUCHAREST_TZ
from .quick_input import SearchSpec

TERMINAL_STATES = {"ready_for_user", "failed", "cancelled", "completed"}
ACTIVE_STATES = {"queued", "claimed", "in_progress", "action_required"}
ACTION_STATES = {"claimed", "in_progress", "action_required"}
ALLOWED_EXTENSION_STATES = {
    "in_progress",
    "action_required",
    "ready_for_user",
    "failed",
    "cancelled",
    "completed",
}
VALID_ACTIONS = {"captcha", "login", "manual"}
_STAGE_RE = re.compile(r"^[a-z0-9_]{1,40}$")
_LONG_DIGITS_RE = re.compile(r"\d{6,}")
_CNP_RE = re.compile(r"(?<!\d)[1-9]\d{12}(?!\d)")
_ORDER_ID_RE = re.compile(r"^[A-Za-z0-9\-_]{1,32}$")
_TIME_RE = re.compile(r"^\d{1,2}:\d{2}$")

# Explicit state machine for updates coming from the bridge/extension.
# ready_for_user can transition to completed (when extension confirms emission),
# stay ready, or be cancelled. Manual completion via UI also works.
_EXTENSION_TRANSITIONS: dict[str, set[str]] = {
    "claimed": {"in_progress", "action_required", "ready_for_user", "failed", "cancelled"},
    "in_progress": {"in_progress", "action_required", "ready_for_user", "failed", "cancelled"},
    "action_required": {"action_required", "in_progress", "ready_for_user", "failed", "cancelled"},
    "ready_for_user": {"ready_for_user", "completed", "cancelled"},
}


class JobError(Exception):
    def __init__(self, message: str, status_code: int = 400, code: str = "job_error"):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code


def _now_iso() -> str:
    return datetime.now(BUCHAREST_TZ).isoformat(timespec="seconds")


@dataclass
class Job:
    id: str
    status: str
    search: SearchSpec
    search_url: str
    beneficiary_labels: list[str]
    beneficiaries: list[dict[str, str]]  # secrets, only for the bridge claim payload
    message: str = "Comanda așteaptă extensia din Brave."
    action: str | None = None
    stage: str = "queued"
    cancel_requested: bool = False
    operator: str = "cfr"
    operator_name: str = "CFR Călători"
    travel_class: int = 2
    discount: str = "elev"
    auto_login: bool = False
    login_attempt_used: bool = False
    capture_screenshot: bool = False
    summary: dict[str, Any] | None = None
    confirmation: dict[str, Any] | None = None
    created_at: str = field(default_factory=_now_iso)
    updated_at: str = field(default_factory=_now_iso)
    history: list[dict[str, Any]] = field(default_factory=list)

    def add_history(self, status: str, stage: str, message: str, action: str | None = None) -> None:
        self.history.append(
            {
                "at": _now_iso(),
                "status": status,
                "stage": stage,
                "message": message,
                "action": action,
            }
        )
        if len(self.history) > 30:
            self.history = self.history[-30:]

    def public(self) -> dict[str, Any]:
        data = self.search.to_dict()
        return {
            "id": self.id,
            "status": self.status,
            "action": self.action,
            "stage": self.stage,
            "message": self.message,
            "search": data,
            "search_url": self.search_url,
            "beneficiaries": list(self.beneficiary_labels),
            "beneficiary_count": len(self.beneficiary_labels),
            "cancel_requested": self.cancel_requested,
            "operator": self.operator,
            "operator_name": self.operator_name,
            "travel_class": self.travel_class,
            "discount": self.discount,
            "auto_login": self.auto_login,
            "login_attempt_used": self.login_attempt_used,
            "capture_screenshot": self.capture_screenshot,
            "summary": dict(self.summary) if isinstance(self.summary, dict) else None,
            "confirmation": dict(self.confirmation) if isinstance(self.confirmation, dict) else None,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "history": list(self.history),
            "price_guard": "zero_only",
        }

    def bridge_payload(self) -> dict[str, Any]:
        data = self.search.to_dict()
        return {
            "job_id": self.id,
            "operator": self.operator,
            "operator_name": self.operator_name,
            "mode": "scholar_free_second_class",
            "travel_class": self.travel_class,
            "discount": self.discount,
            "train": data["train"],
            "route": data["route"],
            "date": data["date"],
            "search_url": self.search_url,
            "count": len(self.beneficiaries),
            "beneficiaries": [
                {
                    "label": item["label"],
                    "id": item["id"],
                    "cnp": item["cnp"],
                    "first_name": item.get("first_name", ""),
                    "last_name": item.get("last_name", ""),
                }
                for item in self.beneficiaries
            ],
            "price_must_be": 0,
            "price_nonzero_message": PRICE_NONZERO_MESSAGE,
            "auto_login": self.auto_login,
            "capture_screenshot": self.capture_screenshot,
            "step_errors": dict(CFR_STEP_ERRORS),
        }


class JobStore:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._jobs: dict[str, Job] = {}

    # ---------- helpers ----------
    def _scrub_secrets(self, job: Job, text: str) -> str:
        for item in job.beneficiaries:
            for secret_value in (item.get("id", ""), item.get("cnp", "")):
                if secret_value:
                    text = text.replace(secret_value, "••••")
        text = _CNP_RE.sub("••••", text)
        return text

    def _sanitize_message(self, job: Job, message: Any) -> str:
        text = "" if message is None else str(message)
        text = re.sub(r"[\x00-\x1f\x7f]+", " ", text)
        text = " ".join(text.split())
        # Defense in depth: never let an ID/CNP reach a public job record or log.
        text = self._scrub_secrets(job, text)
        text = _LONG_DIGITS_RE.sub("••••", text)
        if len(text) > 500:
            text = text[:497].rstrip() + "…"
        return text

    def _sanitize_text_field(self, job: Job, value: Any, max_len: int = 160) -> str:
        text = "" if value is None else str(value)
        text = re.sub(r"[\x00-\x1f\x7f]+", " ", text)
        text = " ".join(text.split())
        text = self._scrub_secrets(job, text)
        if len(text) > max_len:
            text = text[: max_len - 1].rstrip() + "…"
        return text

    def _sanitize_summary(self, job: Job, raw: Any) -> dict[str, Any] | None:
        if not isinstance(raw, dict):
            return None
        out: dict[str, Any] = {}
        allowed_text = (
            "train",
            "route",
            "date",
            "travel_class",
            "discount",
            "price",
            "final_button_label",
        )
        for key in allowed_text:
            if key in raw and raw[key] is not None:
                out[key] = self._sanitize_text_field(job, raw[key], max_len=120)
        for key in ("departure_time", "arrival_time"):
            val = str(raw.get(key) or "").strip()
            if val and _TIME_RE.fullmatch(val):
                out[key] = val
        passengers = raw.get("passengers")
        if isinstance(passengers, list):
            out["passengers"] = [self._sanitize_text_field(job, p, max_len=60) for p in passengers[:12]]
        return out or None

    def _sanitize_confirmation(self, job: Job, raw: Any) -> dict[str, Any] | None:
        if not isinstance(raw, dict):
            return None
        out: dict[str, Any] = {}
        order_id = str(raw.get("order_id") or "").strip()
        if order_id:
            # Scrub exact secret matches and reject any 13-digit CNP pattern.
            order_id_clean = self._scrub_secrets(job, order_id)
            if _ORDER_ID_RE.fullmatch(order_id_clean) and "••••" not in order_id_clean:
                out["order_id"] = order_id_clean
        conf_text = raw.get("confirmation_text")
        if conf_text is not None:
            out["confirmation_text"] = self._sanitize_text_field(job, conf_text, max_len=240)
        if raw.get("confirmed_at"):
            out["confirmed_at"] = self._sanitize_text_field(job, raw["confirmed_at"], max_len=40)
        else:
            out["confirmed_at"] = _now_iso()
        return out or None

    def _get(self, job_id: str) -> Job:
        job = self._jobs.get(job_id)
        if job is None:
            raise JobError("Comanda nu există sau serverul local a fost repornit.", 404, "not_found")
        return job

    # ---------- UI operations ----------
    def create(
        self,
        search: SearchSpec,
        search_url: str,
        selected: list[Any],
        *,
        auto_login: bool = False,
        capture_screenshot: bool = False,
    ) -> Job:
        if not selected:
            raise JobError("Selectează cel puțin un elev.")
        if len(selected) > 12:
            raise JobError("Poți include maximum 12 elevi într-o comandă.")
        with self._lock:
            job_id = secrets.token_hex(8)
            job = Job(
                id=job_id,
                status="queued",
                search=search,
                search_url=search_url,
                beneficiary_labels=[item.label for item in selected],
                beneficiaries=[
                    {
                        "label": item.label,
                        "id": item.id,
                        "cnp": item.cnp,
                        "first_name": getattr(item, "first_name", ""),
                        "last_name": getattr(item, "last_name", ""),
                    }
                    for item in selected
                ],
                message="Comanda așteaptă extensia din Brave.",
                stage="queued",
                operator=getattr(search, "operator", "cfr"),
                operator_name=getattr(search, "operator_name", "CFR Călători"),
                travel_class=getattr(search, "travel_class", 2),
                discount=getattr(search, "discount", "elev"),
                auto_login=bool(auto_login),
                capture_screenshot=bool(capture_screenshot),
            )
            job.add_history("queued", "queued", job.message)
            self._jobs[job_id] = job
            return job

    def public(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            return self._get(job_id).public()

    def list_public(self, limit: int = 20) -> list[dict[str, Any]]:
        with self._lock:
            # Reverse insertion order first so jobs created within the same second stay newest-first.
            jobs = sorted(reversed(list(self._jobs.values())), key=lambda j: j.created_at, reverse=True)
            return [job.public() for job in jobs[:limit]]

    def cancel(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            job = self._get(job_id)
            if job.status == "cancelled":
                return job.public()
            if job.status in {"completed", "failed"}:
                raise JobError("Comanda nu mai poate fi anulată.", 409, "not_cancellable")
            job.cancel_requested = True
            job.status = "cancelled"
            job.stage = "cancelled"
            job.action = None
            job.message = "Comandă anulată."
            job.updated_at = _now_iso()
            job.add_history("cancelled", "cancelled", job.message)
            # Drop secrets as soon as the user cancels.
            job.beneficiaries = []
            return job.public()

    def complete(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            job = self._get(job_id)
            if job.status == "completed":
                return job.public()
            if job.status != "ready_for_user":
                raise JobError(
                    "Comanda poate fi marcată finalizată doar după ce este pregătită în Brave.",
                    409,
                    "invalid_state",
                )
            job.status = "completed"
            job.stage = "completed"
            job.action = None
            job.message = "Comandă finalizată de utilizator."
            job.updated_at = _now_iso()
            job.add_history("completed", "completed", job.message)
            job.beneficiaries = []
            return job.public()

    # ---------- bridge operations ----------
    def claim_next(self) -> dict[str, Any] | None:
        with self._lock:
            queued = sorted(
                (j for j in self._jobs.values() if j.status == "queued" and not j.cancel_requested),
                key=lambda j: j.created_at,
            )
            if not queued:
                return None
            job = queued[0]
            job.status = "claimed"
            job.stage = "opening"
            job.message = "Extensia din Brave a preluat comanda."
            job.updated_at = _now_iso()
            job.add_history("claimed", "opening", job.message)
            return job.bridge_payload()

    def consume_cfr_login_attempt(self, job_id: str) -> None:
        with self._lock:
            job = self._get(job_id)
            if job.cancel_requested or job.status not in ACTION_STATES:
                raise JobError("Comanda nu mai este activă pentru autentificare.", 409, "not_active")
            if job.operator != "cfr":
                raise JobError(
                    "Autentificarea automată este disponibilă doar pentru CFR Călători.",
                    409,
                    "operator_not_supported",
                )
            if not job.auto_login:
                raise JobError(
                    "Autentificarea automată din login.txt nu este activată pentru această comandă.",
                    409,
                    "auto_login_disabled",
                )
            if job.login_attempt_used:
                raise JobError(
                    "Încercarea unică de autentificare automată a fost deja folosită.",
                    409,
                    "login_attempt_exhausted",
                )
            job.login_attempt_used = True
            job.updated_at = _now_iso()
            job.add_history(
                job.status,
                "step5_auto_login",
                "Se folosește o singură încercare de autentificare CFR din login.txt.",
            )

    def attach_screenshot(self, job_id: str, filename: str) -> dict[str, Any]:
        with self._lock:
            job = self._get(job_id)
            if not job.capture_screenshot:
                raise JobError("Capturarea screenshot-ului nu este activată pentru această comandă.", 409, "disabled")
            if job.status not in {"ready_for_user", "completed"}:
                raise JobError(
                    "Screenshot-ul poate fi atașat doar după confirmarea sau pregătirea comenzii.",
                    409,
                    "invalid_state",
                )
            if job.confirmation is None:
                job.confirmation = {}
            job.confirmation["screenshot_file"] = filename
            job.updated_at = _now_iso()
            return job.public()

    def update_from_extension(
        self,
        job_id: str,
        state: str,
        stage: Any,
        message: Any,
        action: Any,
        *,
        summary: Any = None,
        confirmation: Any = None,
    ) -> dict[str, Any]:
        with self._lock:
            job = self._get(job_id)
            if job.status == "cancelled" or job.cancel_requested:
                return {"ok": False, "cancel_requested": True, "status": "cancelled"}
            if state not in ALLOWED_EXTENSION_STATES:
                raise JobError("Stare necunoscută trimisă de extensie.", 400, "invalid_state")
            if job.status == "completed":
                if state == "completed":
                    return {"ok": True, "status": "completed", "cancel_requested": False}
                raise JobError("Comanda este deja finalizată.", 409, "invalid_transition")
            allowed_next = _EXTENSION_TRANSITIONS.get(job.status, set())
            if state not in allowed_next:
                raise JobError(
                    "Extensia a trimis o stare incompatibilă cu progresul comenzii.",
                    409,
                    "invalid_transition",
                )
            if state == "cancelled":
                job.status = "cancelled"
                job.stage = "cancelled"
                job.message = self._sanitize_message(job, message) or "Comandă anulată în extensie."
                job.action = None
                job.cancel_requested = True
                job.updated_at = _now_iso()
                job.add_history("cancelled", "cancelled", job.message)
                job.beneficiaries = []
                return {"ok": True, "status": job.status, "cancel_requested": True}

            clean_stage = str(stage or "").strip()
            if not _STAGE_RE.fullmatch(clean_stage):
                clean_stage = {
                    "in_progress": "working",
                    "action_required": "action_required",
                    "ready_for_user": "step7_ready",
                    "completed": "confirmed",
                    "failed": "failed",
                }[state]
            clean_message = self._sanitize_message(job, message)
            if not clean_message:
                clean_message = {
                    "in_progress": "Extensia lucrează în pagina CFR.",
                    "action_required": "Este nevoie de intervenția ta în Brave.",
                    "ready_for_user": "Totul este pregătit. Verifică și apasă tu butonul final.",
                    "completed": "Bilet emis / Comandă confirmată pe CFR Călători.",
                    "failed": "Extensia s-a oprit din cauza unei erori.",
                }[state]
            if state == "action_required":
                clean_action = str(action or "manual")
                if clean_action not in VALID_ACTIONS:
                    clean_action = "manual"
            else:
                clean_action = None

            clean_summary = self._sanitize_summary(job, summary)
            if clean_summary is not None:
                job.summary = clean_summary
            clean_conf = self._sanitize_confirmation(job, confirmation)
            if clean_conf is not None:
                merged = dict(job.confirmation or {})
                merged.update(clean_conf)
                job.confirmation = merged

            job.status = state
            job.stage = clean_stage
            job.action = clean_action
            job.message = clean_message
            job.updated_at = _now_iso()
            job.add_history(state, clean_stage, clean_message, clean_action)
            if state in {"ready_for_user", "completed", "failed"}:
                # No longer needed by the backend; the extension also drops its copy.
                job.beneficiaries = []
            return {
                "ok": True,
                "status": job.status,
                "cancel_requested": job.cancel_requested,
            }

    def get_job_search_info(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return None
            return {
                "operator": job.operator,
                "category": job.search.train.category,
                "number": job.search.train.number,
                "label": job.search.train.label,
                "origin_name": job.search.origin.name,
                "destination_name": job.search.destination.name,
                "travel_date": job.search.travel_date.isoformat(),
            }

    def extension_state(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                raise JobError("Comanda nu există.", 404, "not_found")
            return {
                "id": job.id,
                "status": job.status,
                "cancel_requested": job.cancel_requested,
                "updated_at": job.updated_at,
            }
