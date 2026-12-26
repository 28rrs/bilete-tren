from __future__ import annotations

import re
from pathlib import Path

import quickjs
from bs4 import BeautifulSoup
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

ROOT_DIR = Path(__file__).resolve().parent.parent
INDEX_HTML = ROOT_DIR / "app" / "static" / "index.html"
STYLES_CSS = ROOT_DIR / "app" / "static" / "styles.css"
APP_JS = ROOT_DIR / "app" / "static" / "app.js"
POPUP_HTML = ROOT_DIR / "extension" / "popup.html"
POPUP_JS = ROOT_DIR / "extension" / "popup.js"


def _make_client(tmp_path):
    settings = Settings(
        root_dir=tmp_path,
        data_dir=tmp_path / "data",
        beneficiaries_file=tmp_path / "cfr.txt",
        login_file=tmp_path / "login.txt",
        regio_file=tmp_path / "regio.txt",
        transferoviar_file=tmp_path / "transferoviar.txt",
    )
    app = create_app(settings)
    return TestClient(app, base_url="http://127.0.0.1:8000")


def test_static_assets_and_csp_headers(tmp_path):
    client = _make_client(tmp_path)
    r_index = client.get("/")
    assert r_index.status_code == 200
    csp = r_index.headers.get("content-security-policy", "")
    assert "script-src 'self'" in csp
    assert "style-src 'self'" in csp

    for asset in ("/static/styles.css", "/static/app.js", "/static/favicon.svg"):
        res = client.get(asset)
        assert res.status_code == 200, f"Asset failed: {asset}"


def _assert_strict_html(html_path: Path) -> BeautifulSoup:
    soup = BeautifulSoup(html_path.read_text(encoding="utf-8"), "html.parser")
    for tag in soup.find_all(True):
        assert not tag.has_attr("style"), f"Inline style attribute found on <{tag.name}> in {html_path.name}"
        for attr in tag.attrs:
            assert not attr.lower().startswith("on"), (
                f"Inline event handler '{attr}' found on <{tag.name}> in {html_path.name}"
            )
    for script in soup.find_all("script"):
        assert script.has_attr("src"), f"Inline <script> found in {html_path.name}"
        src = str(script["src"])
        assert not re.match(r"^https?://", src, re.IGNORECASE), f"External script found: {src}"
    for link in soup.find_all("link"):
        href = str(link.get("href", ""))
        assert not re.match(r"^https?://", href, re.IGNORECASE), f"External link found: {href}"
    return soup


def test_index_html_zero_scroll_wizard_and_csp():
    raw_html = INDEX_HTML.read_text(encoding="utf-8")
    soup = _assert_strict_html(INDEX_HTML)

    # No numbered step badges anywhere in the UI.
    assert soup.select(".step-num") == [], "UI must not contain numbered step badges"

    # Exact unnumbered order: peoplePanel -> searchPanel -> confirmPanel.
    pos_people = raw_html.index('id="peoplePanel"')
    pos_search = raw_html.index('id="searchPanel"')
    pos_confirm = raw_html.index('id="confirmPanel"')
    assert pos_people < pos_search < pos_confirm

    # Progressive visibility: ONLY View 1 (peoplePanel) starts visible.
    assert not soup.find(id="peoplePanel").has_attr("hidden")
    assert soup.find(id="searchPanel").has_attr("hidden")
    assert soup.find(id="confirmPanel").has_attr("hidden")

    required_ids = [
        "peoplePanel",
        "searchPanel",
        "confirmPanel",
        "jobsPanel",
        "pairingPanel",
        "toolsDrawer",
        "sheetBackdrop",
        "navStepPassengers",
        "navStepTrip",
        "navStepConfirm",
        "nextToTripBtn",
        "backToPassengersBtn",
        "nextToConfirmBtn",
        "backToTripBtn",
        "jobsBadge",
        "quickInput",
        "quickApplyBtn",
        "originInput",
        "originList",
        "destinationInput",
        "destinationList",
        "swapRouteBtn",
        "dateInput",
        "datePicker",
        "dateChips",
        "trainInput",
        "operatorSelect",
        "classSelect",
        "discountSelect",
        "autoLoginToggle",
        "screenshotToggle",
        "previewBox",
        "beneficiaryList",
        "addBeneficiaryForm",
        "editBeneficiaryForm",
        "aliasForm",
        "secretsBadge",
        "secretsGrid",
        "recentTrainsList",
        "jobsList",
        "togglePairingBtn",
    ]
    for el_id in required_ids:
        assert soup.find(id=el_id) is not None, f"Missing element id='{el_id}' in index.html"


def test_styles_css_liquid_glass_transitions_and_mobile():
    css = STYLES_CSS.read_text(encoding="utf-8")
    assert "--bg: #000000" in css
    assert "backdrop-filter:" in css
    assert "-webkit-backdrop-filter:" in css
    assert "glassEnterForward" in css
    assert "glassEnterBackward" in css
    assert "SF Pro" in css
    assert "@media (max-width:" in css


def test_popup_html_strict_csp():
    soup = _assert_strict_html(POPUP_HTML)
    for el_id in ("statusBox", "pairForm", "activeBox", "activePill", "openAppBtn", "refreshBtn"):
        assert soup.find(id=el_id) is not None


def test_app_js_no_inline_styles_and_valid_syntax():
    source = APP_JS.read_text(encoding="utf-8")
    assert ".style." not in source, "app.js must not mutate .style.* under strict CSP"
    ctx = quickjs.Context()
    ctx.eval(f"(function() {{\n{source}\n}});")


def test_popup_js_valid_syntax():
    source = POPUP_JS.read_text(encoding="utf-8")
    ctx = quickjs.Context()
    ctx.eval(f"(function() {{\n{source}\n}});")
