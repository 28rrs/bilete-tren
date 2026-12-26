from __future__ import annotations

from abc import ABC, abstractmethod
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from ..quick_input import SearchSpec


class OperatorAdapter(ABC):
    operator_id: str
    display_name: str
    implemented: bool
    domains: tuple[str, ...]
    origin: str
    max_passengers: int
    max_advance_days: int
    supported_classes: tuple[int, ...]
    supported_discounts: tuple[str, ...]
    supports_auto_login: bool
    step_errors: dict[str, str]

    @abstractmethod
    def normalize_discount(self, raw: str | None) -> str:
        """Normalize user-supplied discount text to canonical operator code."""

    @abstractmethod
    def validate_options(self, travel_class: int, discount: str, passenger_count: int) -> None:
        """Validate class, discount and passenger count. Raise InputError on invalid options."""

    @abstractmethod
    def build_search_url(self, spec: SearchSpec) -> str:
        """Build the direct search URL for this operator."""

    @abstractmethod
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
        """Build the claim payload sent to the Brave extension."""

    def meta_dict(self) -> dict[str, Any]:
        return {
            "id": self.operator_id,
            "name": self.display_name,
            "implemented": self.implemented,
            "domains": list(self.domains),
            "origin": self.origin,
            "max_passengers": self.max_passengers,
            "max_advance_days": self.max_advance_days,
            "supported_classes": list(self.supported_classes),
            "supported_discounts": list(self.supported_discounts),
            "supports_auto_login": self.supports_auto_login,
        }
