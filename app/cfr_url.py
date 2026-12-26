from __future__ import annotations

from .adapters.cfr import CfrAdapter
from .quick_input import SearchSpec


def build_search_url(origin: str, spec: SearchSpec) -> str:
    """Build the direct CFR results URL, delegating to CfrAdapter."""
    return CfrAdapter(origin=origin).build_search_url(spec)
