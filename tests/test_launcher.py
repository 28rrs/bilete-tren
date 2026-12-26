from __future__ import annotations

from pathlib import Path

import run as launcher

ROOT_DIR = Path(__file__).resolve().parent.parent


def test_github_and_launcher_files_exist():
    for name in (
        "porneste.bat",
        "creeaza-scurtatura-desktop.bat",
        "cfr.example.txt",
        "login.example.txt",
        "pyproject.toml",
        ".gitignore",
    ):
        assert (ROOT_DIR / name).is_file(), f"Missing {name}"


def test_gitignore_protects_secrets_and_venv():
    lines = {
        line.strip()
        for line in (ROOT_DIR / ".gitignore").read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.strip().startswith("#")
    }
    for required in (".venv/", "data/", "cfr.txt", "login.txt", "regio.txt", "transferoviar.txt"):
        assert required in lines, f".gitignore must ignore {required}"


def test_run_py_cli_and_running_check():
    args = launcher.parse_args(["--no-browser", "--port", "8080"])
    assert args.no_browser is True
    assert args.port == 8080
    assert args.host == "127.0.0.1"
    assert callable(launcher._is_server_running)
    # Unused high port should return False without crashing.
    assert launcher._is_server_running("127.0.0.1", 59997, timeout=0.1) is False
