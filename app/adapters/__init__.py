from __future__ import annotations

from ..quick_input import InputError
from ..stations import fold_text
from .base import OperatorAdapter
from .cfr import CfrAdapter
from .regio import RegioAdapter
from .transferoviar import TransferoviarAdapter

_OPERATOR_ALIASES = {
    "": "cfr",
    "cfr": "cfr",
    "cfr calatori": "cfr",
    "cfrcalatori": "cfr",
    "tfc": "transferoviar",
    "transferoviar": "transferoviar",
    "transferoviar calatori": "transferoviar",
    "regio": "regio",
    "reigo": "regio",
    "regio calatori": "regio",
    "regiocalatori": "regio",
}


def normalize_operator(raw: str | None) -> str:
    if raw is None:
        return "cfr"
    folded = fold_text(str(raw))
    if folded in _OPERATOR_ALIASES:
        return _OPERATOR_ALIASES[folded]
    raise InputError(
        "Operator necunoscut. Deocamdată este suportat CFR Călători.",
        field="operator",
    )


def create_registry(cfr_origin: str = "https://bilete.cfrcalatori.ro") -> dict[str, OperatorAdapter]:
    return {
        "cfr": CfrAdapter(origin=cfr_origin),
        "transferoviar": TransferoviarAdapter(),
        "regio": RegioAdapter(),
    }


__all__ = [
    "OperatorAdapter",
    "CfrAdapter",
    "TransferoviarAdapter",
    "RegioAdapter",
    "normalize_operator",
    "create_registry",
]
