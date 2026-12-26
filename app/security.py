from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import threading
import time
from collections import deque
from pathlib import Path

from .config import Settings
from .utils import atomic_write_text, ensure_private_file

PAIR_FAILURE_WINDOW_SECONDS = 60.0
PAIR_MAX_FAILURES = 8
CONNECTED_WINDOW_SECONDS = 75.0


def _load_or_create_random(path: Path, nbytes: int) -> str:
    ensure_private_file(path, secrets.token_hex(nbytes) + "\n")
    try:
        value = path.read_text(encoding="utf-8").strip()
    except OSError:
        value = ""
    if not re.fullmatch(r"[0-9a-fA-F]{%d,}" % (nbytes * 2), value):
        # Missing, empty or damaged file: regenerate a strong value atomically.
        value = secrets.token_hex(nbytes)
        atomic_write_text(path, value + "\n")
    return value


def compute_pairing_code(secret_hex: str, bridge_token: str) -> str:
    digest = hmac.new(
        bytes.fromhex(secret_hex) if re.fullmatch(r"[0-9a-fA-F]+", secret_hex) and len(secret_hex) % 2 == 0 else secret_hex.encode(),
        f"pair:{bridge_token}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()[:12].upper()
    return f"{digest[0:4]}-{digest[4:8]}-{digest[8:12]}"


def _normalize_code(raw: str) -> str:
    return re.sub(r"[^0-9A-F]", "", (raw or "").upper())


def _constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


class Security:
    """Server secrets, pairing code and local bridge authentication."""

    def __init__(self, settings: Settings):
        self._lock = threading.RLock()
        self.secret: str = _load_or_create_random(settings.secret_file, 32)
        self.bridge_token: str = _load_or_create_random(settings.bridge_token_file, 32)
        self.pairing_code: str = compute_pairing_code(self.secret, self.bridge_token)
        self._pair_failures: deque[float] = deque()
        self._last_seen: float | None = None
        self._extension_version: str | None = None
        self.allowed_hosts = {
            f"127.0.0.1:{settings.api_port}",
            f"localhost:{settings.api_port}",
            f"[::1]:{settings.api_port}",
            "127.0.0.1",
            "localhost",
            "[::1]",
        }
        self.allowed_origins = {
            f"http://127.0.0.1:{settings.api_port}",
            f"http://localhost:{settings.api_port}",
            f"http://[::1]:{settings.api_port}",
        }

    # ---------- browser / UI guard helpers ----------
    def host_allowed(self, host_header: str | None) -> bool:
        return bool(host_header) and host_header.strip().lower() in self.allowed_hosts

    def origin_allowed(self, origin: str | None) -> bool:
        if origin is None:
            return True
        return origin.strip().lower() in self.allowed_origins

    # ---------- pairing ----------
    def check_pairing_code(self, raw_code: str) -> tuple[bool, str | None]:
        """Validate a pairing code. Returns (ok, error_code)."""
        now = time.monotonic()
        with self._lock:
            while self._pair_failures and now - self._pair_failures[0] > PAIR_FAILURE_WINDOW_SECONDS:
                self._pair_failures.popleft()
            if len(self._pair_failures) >= PAIR_MAX_FAILURES:
                return False, "rate_limited"
            supplied = _normalize_code(raw_code)
            expected = _normalize_code(self.pairing_code)
            # Allow a code that still carries hyphens/spaces; reject everything else.
            if len(supplied) == len(expected) and _constant_time_equals(supplied, expected):
                self._pair_failures.clear()
                return True, None
            self._pair_failures.append(now)
            return False, "invalid_code"

    # ---------- bridge auth ----------
    def verify_bridge_token(self, authorization_header: str | None) -> bool:
        if not authorization_header:
            return False
        parts = authorization_header.strip().split(None, 1)
        if len(parts) != 2 or parts[0].lower() != "bearer":
            return False
        supplied = parts[1].strip()
        if not supplied:
            return False
        return _constant_time_equals(supplied, self.bridge_token)

    # ---------- heartbeat ----------
    def mark_seen(self, extension_version: str | None = None) -> None:
        with self._lock:
            self._last_seen = time.time()
            if extension_version:
                self._extension_version = str(extension_version)[:20]

    def connected(self) -> bool:
        with self._lock:
            if self._last_seen is None:
                return False
            return (time.time() - self._last_seen) <= CONNECTED_WINDOW_SECONDS

    def pairing_snapshot(self) -> dict:
        with self._lock:
            last_seen = self._last_seen
            connected = self.connected()
            return {
                "pairing_code": self.pairing_code,
                "connected": connected,
                "last_seen_seconds_ago": None if last_seen is None else max(0, int(time.time() - last_seen)),
                "extension_version": self._extension_version,
                "api_version": 1,
            }
