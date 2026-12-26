from __future__ import annotations

import base64
import binascii
import logging
import re
from datetime import datetime, timedelta
from typing import Any

from fastapi import Depends, FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from .adapters import OperatorAdapter, create_registry, normalize_operator
from .beneficiaries import BeneficiaryError, BeneficiaryStore
from .config import BUCHAREST_TZ, Settings
from .jobs import JobError, JobStore
from .quick_input import (
    MAX_ADVANCE_DAYS,
    InputError,
    SearchSpec,
    format_ro_date,
    search_from_fields,
    search_from_query,
    today_for,
    upcoming_weekend,
)
from .secrets import SecretsManager
from .security import Security
from .stations import StationError
from .timetable import TimetableService
from .utils import atomic_write_text

logger = logging.getLogger("cfr_free_app")
API_VERSION = 1

_MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024
_DATA_URL_RE = re.compile(r"^data:image/(png|jpeg);base64,([A-Za-z0-9+/=\s]+)$", re.IGNORECASE)
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_JPEG_MAGIC = b"\xff\xd8\xff"


class ApiError(Exception):
    def __init__(
        self,
        message: str,
        status_code: int = 400,
        code: str = "error",
        *,
        field: str | None = None,
        suggestions: list[str] | None = None,
    ):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code
        self.field = field
        self.suggestions = suggestions or []


class _Body(BaseModel):
    model_config = ConfigDict(extra="ignore")


class SearchRequest(_Body):
    query: str | None = Field(default=None, max_length=300)
    train: str | None = Field(default=None, max_length=40)
    route: str | None = Field(default=None, max_length=180)
    origin: str | None = Field(default=None, max_length=100)
    destination: str | None = Field(default=None, max_length=100)
    date: str | None = Field(default=None, max_length=40)
    operator: str | None = Field(default=None, max_length=40)
    travel_class: int | None = Field(default=None, ge=1, le=2)
    discount: str | None = Field(default=None, max_length=40)


class JobRequest(SearchRequest):
    beneficiaries: list[str] = Field(default_factory=list, max_length=12)
    auto_login: bool = False
    capture_screenshot: bool = False


class BeneficiaryAddRequest(_Body):
    id: str = Field(max_length=64)
    cnp: str = Field(max_length=64)
    label: str = Field(default="", max_length=100)
    first_name: str = Field(default="", max_length=80)
    last_name: str = Field(default="", max_length=80)
    is_default: bool = False


class BeneficiaryUpdateRequest(_Body):
    label: str | None = Field(default=None, max_length=100)
    first_name: str | None = Field(default=None, max_length=80)
    last_name: str | None = Field(default=None, max_length=80)
    id: str | None = Field(default=None, max_length=64)
    cnp: str | None = Field(default=None, max_length=64)
    is_default: bool | None = None


class StatusRequest(_Body):
    state: str = Field(max_length=30)
    stage: str | None = Field(default=None, max_length=60)
    message: str | None = Field(default=None, max_length=2000)
    action: str | None = Field(default=None, max_length=20)
    summary: dict[str, Any] | None = None
    confirmation: dict[str, Any] | None = None


class AliasAddRequest(_Body):
    alias: str = Field(max_length=80)
    station_name: str = Field(max_length=100)


class ScreenshotRequest(_Body):
    data_url: str = Field(max_length=8_000_000)


class PairRequest(_Body):
    code: str = Field(max_length=40)


class HeartbeatRequest(_Body):
    version: str | None = Field(default=None, max_length=20)


def _error_body(
    message: str,
    code: str,
    field: str | None = None,
    suggestions: list[str] | None = None,
) -> dict[str, Any]:
    err: dict[str, Any] = {"message": message, "code": code}
    if field:
        err["field"] = field
    if suggestions:
        err["suggestions"] = suggestions
    return {"error": err}


def _date_meta(
    adapters: dict[str, OperatorAdapter],
    now: datetime | None = None,
) -> dict[str, Any]:
    today = today_for(now)
    max_date = today + timedelta(days=MAX_ADVANCE_DAYS)
    sat, sun = upcoming_weekend(today)
    weekend_offset = (sat - today).days
    dates = [
        {"label": label, "display": format_ro_date(today + timedelta(days=offset)), "offset": offset}
        for label, offset in (("Azi", 0), ("Mâine", 1), ("Poimâine", 2))
    ]
    dates.append(
        {
            "label": "Weekendul acesta",
            "display": format_ro_date(sat),
            "offset": weekend_offset,
        }
    )
    return {
        "today": format_ro_date(today),
        "max_date": format_ro_date(max_date),
        "max_advance_days": MAX_ADVANCE_DAYS,
        "dates": dates,
        "weekend": {
            "saturday": format_ro_date(sat),
            "sunday": format_ro_date(sun),
        },
        "operators": [adapter.meta_dict() for adapter in adapters.values()],
        "defaults": {
            "operator": "cfr",
            "travel_class": 2,
            "discount": "elev",
        },
    }


def _write_binary_atomic(path, content: bytes) -> None:
    import secrets as _secrets

    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{_secrets.token_hex(6)}.tmp")
    try:
        with open(tmp, "wb") as fh:
            fh.write(content)
            fh.flush()
        try:
            tmp.chmod(0o600)
        except OSError:
            pass
        tmp.replace(path)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    security = Security(settings)
    timetable = TimetableService(settings.timetable_db_file, settings.stations_file)
    catalog = timetable.catalog
    beneficiaries = BeneficiaryStore(settings.beneficiaries_file, security.secret.encode("utf-8"))
    secrets_manager = SecretsManager(settings, beneficiaries)
    adapters = create_registry(settings.cfr_origin)
    jobs = JobStore()

    app = FastAPI(
        title="Bilete CFR elevi - asistent local",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.settings = settings
    app.state.security = security
    app.state.timetable = timetable
    app.state.catalog = catalog
    app.state.beneficiaries = beneficiaries
    app.state.secrets_manager = secrets_manager
    app.state.adapters = adapters
    app.state.jobs = jobs

    # ------------------------------------------------------------------ middleware
    @app.middleware("http")
    async def local_guard(request: Request, call_next):
        host = request.headers.get("host")
        if not security.host_allowed(host):
            return JSONResponse(_error_body("Host local nepermis.", "forbidden_host"), status_code=403)
        path = request.url.path
        if path.startswith("/api/") and not path.startswith("/api/bridge/"):
            origin = request.headers.get("origin")
            if not security.origin_allowed(origin):
                return JSONResponse(_error_body("Origine nepermisă.", "forbidden_origin"), status_code=403)
            site = request.headers.get("sec-fetch-site")
            if site and site.lower() not in {"same-origin", "none"}:
                return JSONResponse(_error_body("Cerere cross-site blocată.", "forbidden_origin"), status_code=403)
            if request.method == "OPTIONS":
                return JSONResponse(_error_body("Cerere nepermisă.", "forbidden"), status_code=403)
            if request.headers.get("x-app-request") != "1":
                return JSONResponse(
                    _error_body("Lipsește antetul aplicației locale (X-App-Request).", "missing_app_header"),
                    status_code=403,
                )

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Cross-Origin-Resource-Policy", "same-origin")
        if path.startswith("/api/") or path == "/" or path.startswith("/static/"):
            response.headers.setdefault("Cache-Control", "no-store")
        if path == "/" or path.startswith("/static/"):
            response.headers.setdefault(
                "Content-Security-Policy",
                "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
                "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
            )
        return response

    # ------------------------------------------------------------------ exceptions
    @app.exception_handler(ApiError)
    async def api_error_handler(_request: Request, exc: ApiError):
        return JSONResponse(
            _error_body(exc.message, exc.code, exc.field, exc.suggestions),
            status_code=exc.status_code,
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(_request: Request, _exc: RequestValidationError):
        # Never echo the offending input: it may contain an ID, CNP or password.
        return JSONResponse(
            _error_body("Datele trimise nu sunt valide. Verifică lungimea și formatul câmpurilor.", "validation_error"),
            status_code=422,
        )

    @app.exception_handler(JobError)
    async def job_error_handler(_request: Request, exc: JobError):
        return JSONResponse(_error_body(exc.message, exc.code), status_code=exc.status_code)

    @app.exception_handler(BeneficiaryError)
    async def beneficiary_error_handler(_request: Request, exc: BeneficiaryError):
        return JSONResponse(_error_body(exc.message, "beneficiary_error"), status_code=400)

    @app.exception_handler(InputError)
    async def input_error_handler(_request: Request, exc: InputError):
        return JSONResponse(
            _error_body(exc.message, "input_error", exc.field, exc.suggestions), status_code=400
        )

    @app.exception_handler(StationError)
    async def station_error_handler(_request: Request, exc: StationError):
        return JSONResponse(
            _error_body(exc.message, "station_error", suggestions=exc.suggestions), status_code=400
        )

    @app.exception_handler(Exception)
    async def unhandled_error_handler(_request: Request, exc: Exception):
        logger.error("Internal error (%s)", type(exc).__name__)
        return JSONResponse(
            _error_body("Eroare internă a aplicației locale. Reîncarcă pagina și încearcă din nou.", "internal_error"),
            status_code=500,
        )

    # ------------------------------------------------------------------ helpers
    def resolve_request(req: SearchRequest, now: datetime | None = None) -> tuple[SearchSpec, OperatorAdapter]:
        try:
            operator_id = normalize_operator(req.operator)
            adapter = adapters[operator_id]
            if not adapter.implemented:
                raise ApiError(
                    f"Operatorul {adapter.display_name} nu este implementat încă. Deocamdată este activ doar CFR Călători.",
                    400,
                    "operator_not_implemented",
                    field="operator",
                )
            discount = adapter.normalize_discount(req.discount)
            travel_class = 2 if req.travel_class is None else int(req.travel_class)
            adapter.validate_options(travel_class, discount, 1)

            has_fields = bool(
                (req.train or "").strip()
                or (req.route or "").strip()
                or (req.origin or "").strip()
                or (req.destination or "").strip()
            )
            if req.query and req.query.strip() and not has_fields:
                spec = search_from_query(
                    req.query,
                    catalog,
                    now,
                    operator=operator_id,
                    travel_class=travel_class,
                    discount=discount,
                )
            else:
                spec = search_from_fields(
                    req.train,
                    req.route,
                    req.date,
                    catalog,
                    now,
                    origin_text=req.origin,
                    destination_text=req.destination,
                    operator=operator_id,
                    travel_class=travel_class,
                    discount=discount,
                )
            return spec, adapter
        except InputError as exc:
            raise ApiError(exc.message, 400, "input_error", field=exc.field, suggestions=exc.suggestions) from exc

    def preview_payload(spec: SearchSpec, adapter: OperatorAdapter, now: datetime | None = None) -> dict[str, Any]:
        return {
            "search": spec.to_dict(),
            "search_url": adapter.build_search_url(spec),
            "date_meta": _date_meta(adapters, now),
        }

    def require_bridge(request: Request) -> None:
        if not security.verify_bridge_token(request.headers.get("authorization")):
            raise ApiError("Token de extensie lipsă sau invalid.", 401, "unauthorized")

    # ------------------------------------------------------------------ public local API (UI)
    @app.get("/api/health")
    async def api_health():
        return {"ok": True, "api_version": API_VERSION, "time": datetime.now(BUCHAREST_TZ).isoformat(timespec="seconds")}

    @app.get("/api/meta")
    async def api_meta():
        return _date_meta(adapters)

    @app.get("/api/stations")
    async def api_stations(q: str = Query(default="", max_length=80), limit: int = Query(default=8, ge=1, le=25)):
        found = timetable.search_stations(q, limit=limit)
        return {"stations": [{"name": s.name, "slug": s.slug, "important": s.important} for s in found]}

    @app.post("/api/search/preview")
    async def api_search_preview(req: SearchRequest):
        spec, adapter = resolve_request(req)
        return preview_payload(spec, adapter)

    @app.get("/api/secrets/status")
    async def api_secrets_status():
        return secrets_manager.public_status()

    @app.get("/api/timetable/stats")
    async def api_timetable_stats():
        return timetable.stats()

    @app.get("/api/timetable/trains")
    async def api_timetable_trains(
        operator: str | None = Query(default=None, max_length=40),
        origin: str | None = Query(default=None, max_length=100),
        destination: str | None = Query(default=None, max_length=100),
        train: str | None = Query(default=None, max_length=20),
        limit: int = Query(default=30, ge=1, le=100),
    ):
        op_id = normalize_operator(operator) if operator else None
        trains = timetable.find_trains(
            operator=op_id,
            origin=origin,
            destination=destination,
            train_number=train,
            limit=limit,
        )
        return {"trains": trains}

    @app.get("/api/timetable/aliases")
    async def api_timetable_aliases(source: str | None = Query(default=None, max_length=20)):
        return {"aliases": timetable.list_aliases(source=source or None)}

    @app.post("/api/timetable/aliases", status_code=201)
    async def api_timetable_aliases_add(req: AliasAddRequest):
        alias = timetable.add_alias(req.alias, req.station_name)
        return {"alias": alias}

    @app.get("/api/beneficiaries")
    async def api_beneficiaries_list():
        return beneficiaries.public_list()

    @app.post("/api/beneficiaries", status_code=201)
    async def api_beneficiaries_add(req: BeneficiaryAddRequest):
        try:
            items = beneficiaries.add(
                req.id,
                req.cnp,
                req.label,
                first_name=req.first_name,
                last_name=req.last_name,
                is_default=req.is_default,
            )
        except BeneficiaryError as exc:
            raise ApiError(exc.message, 400, "beneficiary_error") from exc
        return {"beneficiaries": items, "file_exists": True, "error": None}

    @app.patch("/api/beneficiaries/{ref}")
    async def api_beneficiaries_update(ref: str, req: BeneficiaryUpdateRequest):
        try:
            new_ref, items = beneficiaries.update(
                ref,
                label=req.label,
                first_name=req.first_name,
                last_name=req.last_name,
                id_value=req.id,
                cnp_value=req.cnp,
                is_default=req.is_default,
            )
        except BeneficiaryError as exc:
            raise ApiError(exc.message, 400, "beneficiary_error") from exc
        return {"ref": new_ref, "beneficiaries": items, "file_exists": True, "error": None}

    @app.delete("/api/beneficiaries/{ref}")
    async def api_beneficiaries_remove(ref: str):
        try:
            items = beneficiaries.remove(ref)
        except BeneficiaryError as exc:
            raise ApiError(exc.message, 400, "beneficiary_error") from exc
        return {"beneficiaries": items, "file_exists": True, "error": None}

    @app.get("/api/jobs")
    async def api_jobs_list():
        return {"jobs": jobs.list_public(20)}

    @app.post("/api/jobs", status_code=201)
    async def api_jobs_create(req: JobRequest):
        spec, adapter = resolve_request(req)
        try:
            selected = beneficiaries.select_for_job(req.beneficiaries)
        except BeneficiaryError as exc:
            raise ApiError(exc.message, 400, "beneficiary_error") from exc
        try:
            adapter.validate_options(spec.travel_class, spec.discount, len(selected))
        except InputError as exc:
            raise ApiError(exc.message, 400, "input_error", field=exc.field) from exc
        url = adapter.build_search_url(spec)
        job = jobs.create(
            spec,
            url,
            selected,
            auto_login=req.auto_login,
            capture_screenshot=req.capture_screenshot,
        )
        return {"job": job.public()}

    @app.get("/api/jobs/{job_id}")
    async def api_job_get(job_id: str):
        return {"job": jobs.public(job_id)}

    @app.post("/api/jobs/{job_id}/cancel")
    async def api_job_cancel(job_id: str):
        return {"job": jobs.cancel(job_id)}

    @app.post("/api/jobs/{job_id}/complete")
    async def api_job_complete(job_id: str):
        return {"job": jobs.complete(job_id)}

    @app.get("/api/bridge/pairing")
    async def api_bridge_pairing():
        return security.pairing_snapshot()

    # ------------------------------------------------------------------ bridge API (extension, Bearer token)
    @app.post("/api/bridge/pair")
    async def api_bridge_pair(req: PairRequest):
        ok, error_code = security.check_pairing_code(req.code)
        if not ok:
            if error_code == "rate_limited":
                raise ApiError(
                    "Prea multe încercări greșite. Așteaptă un minut și încearcă din nou.",
                    429,
                    "rate_limited",
                )
            raise ApiError(
                "Cod de conectare greșit. Verifică codul afișat în aplicația locală.",
                400,
                "invalid_code",
            )
        return {"token": security.bridge_token, "api_version": API_VERSION}

    @app.post("/api/bridge/heartbeat")
    async def api_bridge_heartbeat(req: HeartbeatRequest, _: None = Depends(require_bridge)):
        security.mark_seen(req.version)
        return {"ok": True, "api_version": API_VERSION}

    @app.post("/api/bridge/jobs/claim")
    async def api_bridge_claim(_: None = Depends(require_bridge)):
        security.mark_seen()
        return {"job": jobs.claim_next(), "api_version": API_VERSION}

    @app.get("/api/bridge/jobs/{job_id}")
    async def api_bridge_job_state(job_id: str, _: None = Depends(require_bridge)):
        security.mark_seen()
        try:
            state = jobs.extension_state(job_id)
        except JobError as exc:
            raise ApiError(exc.message, exc.status_code, exc.code) from exc
        return {"job": state}

    @app.post("/api/bridge/jobs/{job_id}/status")
    async def api_bridge_job_status(job_id: str, req: StatusRequest, _: None = Depends(require_bridge)):
        security.mark_seen()
        result = jobs.update_from_extension(
            job_id,
            req.state,
            req.stage,
            req.message,
            req.action,
            summary=req.summary,
            confirmation=req.confirmation,
        )
        # Opportunistically cache observed departure/arrival times in SQLite.
        if result.get("ok") and isinstance(req.summary, dict):
            dep_time = str(req.summary.get("departure_time") or "").strip()
            arr_time = str(req.summary.get("arrival_time") or "").strip()
            if dep_time or arr_time:
                info = jobs.get_job_search_info(job_id)
                if info:
                    try:
                        timetable.upsert_observed_train(
                            operator=info["operator"],
                            category=info["category"],
                            number=info["number"],
                            label=info["label"],
                            origin_name=info["origin_name"],
                            destination_name=info["destination_name"],
                            departure_time=dep_time,
                            arrival_time=arr_time,
                            travel_date=info["travel_date"],
                        )
                    except Exception:
                        pass
        return result

    @app.post("/api/bridge/jobs/{job_id}/cfr-login")
    async def api_bridge_job_cfr_login(job_id: str, _: None = Depends(require_bridge)):
        security.mark_seen()
        jobs.consume_cfr_login_attempt(job_id)
        creds = secrets_manager.get_cfr_login()
        if creds is None:
            raise ApiError(
                "Fișierul login.txt nu conține emailul și parola CFR.",
                404,
                "cfr_login_missing",
            )
        return JSONResponse(
            {"ok": True, "email": creds.email, "password": creds.password},
            headers={"Cache-Control": "no-store"},
        )

    @app.post("/api/bridge/jobs/{job_id}/screenshot")
    async def api_bridge_job_screenshot(job_id: str, req: ScreenshotRequest, _: None = Depends(require_bridge)):
        security.mark_seen()
        match = _DATA_URL_RE.match(req.data_url.strip())
        if not match:
            raise ApiError("Format screenshot invalid (acceptat PNG/JPEG base64).", 400, "invalid_screenshot")
        ext = "png" if match.group(1).lower() == "png" else "jpg"
        try:
            raw_bytes = base64.b64decode(match.group(2), validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ApiError("Date base64 invalide pentru screenshot.", 400, "invalid_screenshot") from exc
        if len(raw_bytes) == 0 or len(raw_bytes) > _MAX_SCREENSHOT_BYTES:
            raise ApiError("Dimensiunea screenshot-ului depășește limita de 5 MB.", 400, "screenshot_too_large")
        if ext == "png" and not raw_bytes.startswith(_PNG_MAGIC):
            raise ApiError("Fișierul PNG nu este valid.", 400, "invalid_screenshot")
        if ext == "jpg" and not raw_bytes.startswith(_JPEG_MAGIC):
            raise ApiError("Fișierul JPEG nu este valid.", 400, "invalid_screenshot")

        # Validate job exists and screenshot capture is allowed before writing disk file.
        safe_job_id = re.sub(r"[^0-9a-f]", "", job_id.lower())
        if not safe_job_id:
            raise ApiError("ID comandă invalid.", 400, "invalid_job_id")
        filename = f"job_{safe_job_id}.{ext}"
        public_job = jobs.attach_screenshot(job_id, filename)
        _write_binary_atomic(settings.screenshots_dir / filename, raw_bytes)
        return {"ok": True, "screenshot_file": filename, "job": public_job}

    # ------------------------------------------------------------------ static UI
    if settings.static_dir.exists():
        app.mount("/static", StaticFiles(directory=str(settings.static_dir)), name="static")

        @app.get("/", include_in_schema=False)
        async def index():
            return FileResponse(settings.static_dir / "index.html")

        @app.get("/favicon.ico", include_in_schema=False)
        async def favicon():
            icon = settings.static_dir / "favicon.svg"
            if icon.exists():
                return FileResponse(icon, media_type="image/svg+xml")
            return Response(status_code=204)

    return app


app = create_app()
