from __future__ import annotations

import re
from pathlib import Path

EXT_DIR = Path(__file__).resolve().parent.parent / "extension"


def test_final_button_is_never_clicked():
    js_files = list(EXT_DIR.rglob("*.js"))
    assert js_files
    for path in js_files:
        text = path.read_text(encoding="utf-8")
        # Never call .click() / clickEl() directly on button-next-step-7
        assert not re.search(r"button-next-step-7[^\n;]{0,80}\.click\s*\(", text), f"Direct click on final button in {path}"
        assert not re.search(r"clickEl\s*\([^)]*button-next-step-7", text), f"clickEl on final button in {path}"
        assert not re.search(r"clickEl\s*\(\s*finalBtn\s*\)", text), f"clickEl(finalBtn) in {path}"
        assert not re.search(r"finalBtn\.click\s*\(", text), f"finalBtn.click() in {path}"


def test_passwords_are_never_persisted_in_extension_storage():
    for path in EXT_DIR.rglob("*.js"):
        text = path.read_text(encoding="utf-8")
        for match in re.finditer(r"chrome\.storage\.[a-z]+\.set\s*\(([\s\S]{0,400}?)\)", text):
            block = match.group(1).lower()
            assert "password" not in block, f"Possible password persisted to chrome.storage in {path}"
