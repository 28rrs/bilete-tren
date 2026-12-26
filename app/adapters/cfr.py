from __future__ import annotations

from typing import TYPE_CHECKING, Any
from urllib.parse import quote, urlencode

from ..quick_input import InputError
from ..stations import fold_text
from .base import OperatorAdapter

if TYPE_CHECKING:
    from ..quick_input import SearchSpec

_TRAIN_RESULTS_PATH = "/ro-RO/Rute-trenuri"

PRICE_NONZERO_MESSAGE = "Nu există gratuitate pentru această rută/tren"

CFR_STEP_ERRORS: dict[str, str] = {
    "step2_class": "Site-ul CFR s-a schimbat la pasul selectării clasei.",
    "step3_discount": "Site-ul CFR s-a schimbat la pasul selectării reducerii.",
    "step4_price": "Site-ul CFR s-a schimbat la pasul verificării prețului.",
    "step5_login": "Site-ul CFR s-a schimbat la pasul autentificării.",
    "step7_passengers": "Site-ul CFR s-a schimbat la pasul completării datelor călătorilor.",
    "step7_final_button": "Site-ul CFR s-a schimbat la pasul butonului final de emitere.",
}

_SCHOLAR_ALIASES = {
    "",
    "elev",
    "elevi",
    "gratuitate",
    "gratuit",
    "elev gratuitate",
    "gratuitate elev",
    "scholar",
    "scholar free",
    "scholarticket",
    "scholar_free",
}


class CfrAdapter(OperatorAdapter):
    operator_id = "cfr"
    display_name = "CFR Călători"
    implemented = True
    domains = ("bilete.cfrcalatori.ro",)
    max_passengers = 12
    max_advance_days = 29
    supported_classes = (2,)
    supported_discounts = ("elev",)
    supports_auto_login = True
    step_errors = CFR_STEP_ERRORS

    def __init__(self, origin: str = "https://bilete.cfrcalatori.ro"):
        self.origin = origin.rstrip("/")

    def normalize_discount(self, raw: str | None) -> str:
        if raw is None:
            return "elev"
        folded = fold_text(str(raw))
        if folded in _SCHOLAR_ALIASES or str(raw).strip().lower() in _SCHOLAR_ALIASES:
            return "elev"
        raise InputError(
            "Deocamdată pentru CFR Călători este acceptată doar reducerea „Elev / gratuitate”.",
            field="discount",
        )

    def validate_options(self, travel_class: int, discount: str, passenger_count: int) -> None:
        if travel_class != 2:
            raise InputError(
                "Gratuitatea pentru elevi la CFR Călători este disponibilă doar la clasa a 2-a.",
                field="travel_class",
            )
        self.normalize_discount(discount)
        if not (1 <= passenger_count <= self.max_passengers):
            raise InputError(
                f"CFR Călători permite între 1 și {self.max_passengers} elevi într-o comandă.",
                field="beneficiaries",
            )

    def build_search_url(self, spec: SearchSpec) -> str:
        """Build the direct CFR results URL, bypassing the search form/date picker."""
        dep = quote(spec.origin.slug, safe="()-._~")
        arr = quote(spec.destination.slug, safe="()-._~")
        query = urlencode(
            [
                ("DepartureDate", spec.date_display),
                ("TimeSelectionId", "0"),
                ("MinutesInDay", "0"),
                ("OrderingTypeId", "0"),
                ("ConnectionsTypeId", "1"),
                ("BetweenTrainsMinimumMinutes", "15"),
            ]
        )
        return f"{self.origin}{_TRAIN_RESULTS_PATH}/{dep}/{arr}?{query}"

    def build_bridge_payload(
        self,
        *,
        job_id: str,
        spec: SearchSpec,
        search_url: str,
        beneficiaries: list[dict[str, str]],
        auto_login: bool = False,
        capture_screenshot: bool = False,
    ) -> dict[str, Any]:
        data = spec.to_dict()
        return {
            "job_id": job_id,
            "operator": self.operator_id,
            "operator_name": self.display_name,
            "mode": "scholar_free_second_class",
            "travel_class": spec.travel_class,
            "discount": spec.discount,
            "train": data["train"],
            "route": data["route"],
            "date": data["date"],
            "search_url": search_url,
            "count": len(beneficiaries),
            "beneficiaries": [
                {
                    "label": item.get("label", ""),
                    "id": item.get("id", ""),
                    "cnp": item.get("cnp", ""),
                    "first_name": item.get("first_name", ""),
                    "last_name": item.get("last_name", ""),
                }
                for item in beneficiaries
            ],
            "price_must_be": 0,
            "price_nonzero_message": PRICE_NONZERO_MESSAGE,
            "auto_login": bool(auto_login),
            "capture_screenshot": bool(capture_screenshot),
            "step_errors": dict(self.step_errors),
        }
