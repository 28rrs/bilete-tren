from __future__ import annotations

import base64

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

_CNP_KEY = "279146358279"
_UI_HEADERS = {"X-App-Request": "1"}
_TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
)


def make_cnp(prefix12: str) -> str:
    total = sum(int(a) * int(b) for a, b in zip(prefix12, _CNP_KEY)) % 11
    return prefix12 + str(1 if total == 10 else total)


def _make_client(tmp_path):
    cnp1 = make_cnp("508051512345")
    cnp2 = make_cnp("609032012345")
    cfr_path = tmp_path / "cfr.txt"
    cfr_path.write_text(f"# Ion\n2345678\n{cnp1}\n", encoding="utf-8")
    regio_path = tmp_path / "regio.txt"
    regio_path.write_text(f"AB-12345\n{cnp1}\n", encoding="utf-8")
    tfc_path = tmp_path / "transferoviar.txt"
    tfc_path.write_text(f"12345\n{cnp1}\n", encoding="utf-8")
    login_path = tmp_path / "login.txt"
    login_path.write_text(
        "login https://bilete.cfrcalatori.ro/: student@example.com\n"
        "password: SecretPass99!\n",
        encoding="utf-8",
    )
    settings = Settings(
        root_dir=tmp_path,
        data_dir=tmp_path / "data",
        beneficiaries_file=cfr_path,
        login_file=login_path,
        regio_file=regio_path,
        transferoviar_file=tfc_path,
    )
    app = create_app(settings)
    client = TestClient(app, base_url="http://127.0.0.1:8000")
    return client, cnp1, cnp2


def test_security_guard_requires_app_header(tmp_path):
    client, _, _ = _make_client(tmp_path)
    r = client.get("/api/health")
    assert r.status_code == 403
    r_ok = client.get("/api/health", headers=_UI_HEADERS)
    assert r_ok.status_code == 200
    assert r_ok.json()["ok"] is True


def test_meta_secrets_and_timetable_endpoints(tmp_path):
    client, cnp1, _ = _make_client(tmp_path)

    meta = client.get("/api/meta", headers=_UI_HEADERS)
    assert meta.status_code == 200
    m = meta.json()
    assert any(d["label"] == "Weekendul acesta" for d in m["dates"])
    assert m["defaults"] == {"operator": "cfr", "travel_class": 2, "discount": "elev"}
    assert len(m["operators"]) == 3

    sec = client.get("/api/secrets/status", headers=_UI_HEADERS)
    assert sec.status_code == 200
    s = sec.json()
    assert s["cfr"]["valid"] is True
    assert s["regio"]["valid"] is True
    assert s["transferoviar"]["valid"] is True
    assert s["login"]["valid"] is True
    assert "SecretPass99!" not in sec.text
    assert cnp1 not in sec.text

    stats = client.get("/api/timetable/stats", headers=_UI_HEADERS)
    assert stats.status_code == 200
    assert stats.json()["stations"] >= 1500

    alias_res = client.post(
        "/api/timetable/aliases",
        headers=_UI_HEADERS,
        json={"alias": "acasa", "station_name": "Râmnicu Sărat"},
    )
    assert alias_res.status_code == 201
    preview = client.post(
        "/api/search/preview",
        headers=_UI_HEADERS,
        json={"train": "R 18401", "origin": "acasa", "destination": "focsani", "date": "mâine"},
    )
    assert preview.status_code == 200
    assert preview.json()["search"]["route"]["from"]["name"] == "Râmnicu Sărat"


def test_beneficiaries_crud_and_patch(tmp_path):
    client, _, cnp2 = _make_client(tmp_path)

    r_list = client.get("/api/beneficiaries", headers=_UI_HEADERS)
    assert r_list.status_code == 200
    assert len(r_list.json()["beneficiaries"]) == 1

    r_add = client.post(
        "/api/beneficiaries",
        headers=_UI_HEADERS,
        json={
            "label": "Maria",
            "id": "3456789",
            "cnp": cnp2,
            "first_name": "Maria",
            "last_name": "Popescu",
            "is_default": True,
        },
    )
    assert r_add.status_code == 201
    items = r_add.json()["beneficiaries"]
    assert len(items) == 2
    maria_ref = items[1]["ref"]
    assert items[1]["is_default"] is True

    r_patch = client.patch(
        f"/api/beneficiaries/{maria_ref}",
        headers=_UI_HEADERS,
        json={"label": "Maria P.", "first_name": "Ana Maria"},
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["ref"] == maria_ref
    updated = {x["ref"]: x for x in r_patch.json()["beneficiaries"]}[maria_ref]
    assert updated["label"] == "Maria P."
    assert updated["first_name"] == "Ana Maria"

    r_del = client.delete(f"/api/beneficiaries/{maria_ref}", headers=_UI_HEADERS)
    assert r_del.status_code == 200
    assert len(r_del.json()["beneficiaries"]) == 1


def test_full_job_lifecycle_single_use_login_and_screenshot(tmp_path):
    client, cnp1, cnp2 = _make_client(tmp_path)

    # Pair extension
    pair_info = client.get("/api/bridge/pairing", headers=_UI_HEADERS).json()
    code = pair_info["pairing_code"]
    bad_pair = client.post("/api/bridge/pair", json={"code": "0000-0000-0000"})
    assert bad_pair.status_code == 400
    good_pair = client.post("/api/bridge/pair", json={"code": code})
    assert good_pair.status_code == 200
    bridge_headers = {"Authorization": f"Bearer {good_pair.json()['token']}"}

    # Add second beneficiary
    client.post(
        "/api/beneficiaries",
        headers=_UI_HEADERS,
        json={"label": "Maria", "id": "3456789", "cnp": cnp2},
    )

    # Create job for ALL beneficiaries with auto_login & capture_screenshot enabled
    r_job = client.post(
        "/api/jobs",
        headers=_UI_HEADERS,
        json={
            "query": "r18401, rm sarat - focsani, 27.12.2026",
            "beneficiaries": ["all"],
            "auto_login": True,
            "capture_screenshot": True,
        },
    )
    assert r_job.status_code == 201
    job_id = r_job.json()["job"]["id"]
    assert r_job.json()["job"]["beneficiary_count"] == 2
    assert cnp1 not in r_job.text
    assert cnp2 not in r_job.text

    # Reject non-CFR operators clearly
    r_tfc = client.post(
        "/api/jobs",
        headers=_UI_HEADERS,
        json={
            "train": "R 18401",
            "route": "rm sarat - focsani",
            "date": "27.12.2026",
            "operator": "transferoviar",
            "beneficiaries": ["default"],
        },
    )
    assert r_tfc.status_code == 400
    assert r_tfc.json()["error"]["code"] == "operator_not_implemented"

    # Bridge claim
    claimed = client.post("/api/bridge/jobs/claim", headers=bridge_headers).json()["job"]
    assert claimed["job_id"] == job_id
    assert len(claimed["beneficiaries"]) == 2
    assert claimed["auto_login"] is True
    assert claimed["capture_screenshot"] is True

    # Single-use CFR login: 1st succeeds, 2nd returns 409
    r_login1 = client.post(f"/api/bridge/jobs/{job_id}/cfr-login", headers=bridge_headers)
    assert r_login1.status_code == 200
    assert r_login1.json()["email"] == "student@example.com"
    assert r_login1.json()["password"] == "SecretPass99!"

    r_login2 = client.post(f"/api/bridge/jobs/{job_id}/cfr-login", headers=bridge_headers)
    assert r_login2.status_code == 409

    # Report ready_for_user with summary (attempting secret leak to verify scrubbing!)
    r_ready = client.post(
        f"/api/bridge/jobs/{job_id}/status",
        headers=bridge_headers,
        json={
            "state": "ready_for_user",
            "stage": "step7_ready",
            "message": f"Gata pentru {cnp1} si 2345678",
            "summary": {
                "train": "R 18401",
                "route": "Râmnicu Sărat → Focșani",
                "date": "27.12.2026",
                "departure_time": "08:15",
                "arrival_time": "09:05",
                "travel_class": "Clasa a 2-a",
                "discount": "Elev / Gratuitate",
                "price": "0 Lei",
                "passengers": ["Ion", "Maria"],
                "final_button_label": "Finalizează comanda",
            },
        },
    )
    assert r_ready.status_code == 200
    pub = client.get(f"/api/jobs/{job_id}", headers=_UI_HEADERS).json()["job"]
    assert pub["status"] == "ready_for_user"
    assert cnp1 not in pub["message"]
    assert "2345678" not in pub["message"]
    assert pub["summary"]["departure_time"] == "08:15"

    # Observed train was opportunistically cached into SQLite!
    trains = client.get("/api/timetable/trains?train=18401", headers=_UI_HEADERS).json()["trains"]
    assert len(trains) == 1
    assert trains[0]["departure_time"] == "08:15"

    # Extension confirms order automatically -> completed
    r_done = client.post(
        f"/api/bridge/jobs/{job_id}/status",
        headers=bridge_headers,
        json={
            "state": "completed",
            "stage": "confirmed",
            "message": "Bilet emis",
            "confirmation": {
                "order_id": "CFR-123456",
                "confirmation_text": f"Comanda confirmata {cnp1}",
            },
        },
    )
    assert r_done.status_code == 200
    assert r_done.json()["status"] == "completed"

    # Upload valid PNG screenshot
    data_url = "data:image/png;base64," + base64.b64encode(_TINY_PNG).decode("ascii")
    r_shot = client.post(
        f"/api/bridge/jobs/{job_id}/screenshot",
        headers=bridge_headers,
        json={"data_url": data_url},
    )
    assert r_shot.status_code == 200
    assert r_shot.json()["screenshot_file"] == f"job_{job_id}.png"

    final_pub = client.get(f"/api/jobs/{job_id}", headers=_UI_HEADERS).json()["job"]
    assert final_pub["status"] == "completed"
    assert final_pub["confirmation"]["order_id"] == "CFR-123456"
    assert cnp1 not in final_pub["confirmation"]["confirmation_text"]
    assert final_pub["confirmation"]["screenshot_file"] == f"job_{job_id}.png"

    # Reject invalid screenshot
    r_bad_shot = client.post(
        f"/api/bridge/jobs/{job_id}/screenshot",
        headers=bridge_headers,
        json={"data_url": "data:image/png;base64,bm90YXBuZw=="},
    )
    assert r_bad_shot.status_code == 400


def test_cfr_login_disabled_returns_409(tmp_path):
    client, _, _ = _make_client(tmp_path)
    code = client.get("/api/bridge/pairing", headers=_UI_HEADERS).json()["pairing_code"]
    token = client.post("/api/bridge/pair", json={"code": code}).json()["token"]
    bridge_headers = {"Authorization": f"Bearer {token}"}

    r_job = client.post(
        "/api/jobs",
        headers=_UI_HEADERS,
        json={
            "query": "r18401, rm sarat - focsani, 27.12.2026",
            "beneficiaries": ["default"],
            "auto_login": False,
        },
    )
    job_id = r_job.json()["job"]["id"]
    client.post("/api/bridge/jobs/claim", headers=bridge_headers)

    r_login = client.post(f"/api/bridge/jobs/{job_id}/cfr-login", headers=bridge_headers)
    assert r_login.status_code == 409
