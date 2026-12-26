from __future__ import annotations

from typing import TYPE_CHECKING, Any

from ..quick_input import InputError
from .base import OperatorAdapter

if TYPE_CHECKING:
    from ..quick_input import SearchSpec


class TransferoviarAdapter(OperatorAdapter):
    operator_id = "transferoviar"
    display_name = "Transferoviar Călători"
    implemented = False
    domains = ("bilete.transferoviarcalatori.ro",)
    origin = "https://bilete.transferoviarcalatori.ro"
    max_passengers = 1
    max_advance_days = 30
    supported_classes = (2,)
    supported_discounts = ("elev",)
    supports_auto_login = False
    step_errors: dict[str, str] = {}

    def normalize_discount(self, raw: str | None) -> str:
        return "elev"

    def validate_options(self, travel_class: int, discount: str, passenger_count: int) -> None:
        raise InputError(
            "Operatorul Transferoviar Călători nu este implementat încă. Deocamdată este activ doar CFR Călători.",
            field="operator",
        )

    def build_search_url(self, spec: SearchSpec) -> str:
        raise InputError(
            "Operatorul Transferoviar Călători nu este implementat încă. Deocamdată este activ doar CFR Călători.",
            field="operator",
        )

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
        raise InputError(
            "Operatorul Transferoviar Călători nu este implementat încă. Deocamdată este activ doar CFR Călători.",
            field="operator",
        )
