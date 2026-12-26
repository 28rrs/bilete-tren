"""Start the local CFR free-ticket assistant and open it in Brave."""
from __future__ import annotations

import argparse
import os
import socket
import subprocess
import threading
import time
import webbrowser
from pathlib import Path

import uvicorn

from app.main import app


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Asistent local bilete CFR elevi")
    parser.add_argument("--host", default="127.0.0.1", help="Adresa locală de ascultare (implicit 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Portul local (implicit 8000)")
    parser.add_argument("--no-browser", action="store_true", help="Nu deschide browserul automat")
    return parser.parse_args(argv)


def _is_server_running(host: str, port: int, timeout: float = 0.4) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def _find_brave_executable() -> Path | None:
    candidates = [
        Path(os.environ.get("LOCALAPPDATA", "")) / "BraveSoftware" / "Brave-Browser" / "Application" / "brave.exe",
        Path(os.environ.get("ProgramFiles", "")) / "BraveSoftware" / "Brave-Browser" / "Application" / "brave.exe",
        Path(os.environ.get("ProgramFiles(x86)", "")) / "BraveSoftware" / "Brave-Browser" / "Application" / "brave.exe",
    ]
    for path in candidates:
        if str(path) and path.is_file():
            return path
    return None


def _open_in_browser(url: str) -> None:
    brave = _find_brave_executable()
    if brave is not None:
        try:
            subprocess.Popen([str(brave), url], close_fds=True)
            return
        except OSError:
            pass
    try:
        webbrowser.open(url)
    except Exception:
        pass


def _open_when_ready(host: str, port: int, url: str) -> None:
    deadline = time.monotonic() + 15.0
    while time.monotonic() < deadline:
        if _is_server_running(host, port, timeout=0.25):
            _open_in_browser(url)
            return
        time.sleep(0.2)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    url = f"http://{args.host}:{args.port}"

    if _is_server_running(args.host, args.port):
        print(f"Aplicația rulează deja pe {url}.")
        if not args.no_browser:
            _open_in_browser(url)
        return 0

    print(f"Se pornește Bilete CFR Elevi pe {url} ...")
    if not args.no_browser:
        thread = threading.Thread(target=_open_when_ready, args=(args.host, args.port, url), daemon=True)
        thread.start()

    uvicorn.run(app, host=args.host, port=args.port, log_level="info")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
