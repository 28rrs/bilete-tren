from __future__ import annotations

from app.beneficiaries import BeneficiaryStore
from app.config import Settings
from app.secrets import SecretsManager, mask_email, parse_login_file, parse_operator_file

_CNP_KEY = "279146358279"


def make_cnp(prefix12: str) -> str:
    total = sum(int(a) * int(b) for a, b in zip(prefix12, _CNP_KEY)) % 11
    return prefix12 + str(1 if total == 10 else total)


def test_parse_all_four_synthetic_files(tmp_path):
    cnp1 = make_cnp("508051512345")
    cnp2 = make_cnp("609032012345")

    cfr_path = tmp_path / "cfr.txt"
    cfr_path.write_text(f"# Eu\n2345678\n{cnp1}\n# Coleg\n3456789\n{cnp2}\n", encoding="utf-8")

    regio_path = tmp_path / "regio.txt"
    regio_path.write_text(f"AB-12345\n{cnp1}\n", encoding="utf-8")

    tfc_path = tmp_path / "transferoviar.txt"
    tfc_path.write_text(f"12345\n{cnp1}\n", encoding="utf-8")

    login_path = tmp_path / "login.txt"
    login_path.write_text(
        "login https://bilete.cfrcalatori.ro/: student.test@example.com\n"
        "password: SuperSecretPassword1!\n"
        "mentionare: sunt deja logat in browser\n\n"
        "student.test@example.com si pentru regio calatori si transferoviar calatori.\n",
        encoding="utf-8",
    )

    regio_entries = parse_operator_file(regio_path, "regio")
    assert len(regio_entries) == 1
    assert regio_entries[0].id == "AB-12345"

    tfc_entries = parse_operator_file(tfc_path, "transferoviar")
    assert len(tfc_entries) == 1
    assert tfc_entries[0].id == "12345"

    creds, login_status = parse_login_file(login_path)
    assert creds is not None
    assert creds.email == "student.test@example.com"
    assert creds.password == "SuperSecretPassword1!"
    assert "SuperSecretPassword1!" not in repr(creds)
    assert "student.test@example.com" not in repr(creds)

    assert login_status.exists is True
    assert login_status.valid is True
    assert login_status.cfr_configured is True
    assert login_status.transferoviar_has_password is False
    assert login_status.regio_has_password is False
    assert login_status.cfr_masked_email == mask_email("student.test@example.com")

    settings = Settings(
        root_dir=tmp_path,
        data_dir=tmp_path / "data",
        beneficiaries_file=cfr_path,
        login_file=login_path,
        regio_file=regio_path,
        transferoviar_file=tfc_path,
    )
    store = BeneficiaryStore(cfr_path, b"secret-bytes")
    mgr = SecretsManager(settings, store)
    status = mgr.public_status()
    assert status["cfr"] == {"exists": True, "valid": True, "count": 2, "error": None}
    assert status["regio"] == {"exists": True, "valid": True, "count": 1, "error": None}
    assert status["transferoviar"] == {"exists": True, "valid": True, "count": 1, "error": None}
    assert status["login"]["valid"] is True
    assert "SuperSecretPassword1!" not in str(status)
    assert cnp1 not in str(status)


def test_missing_and_partial_login_file(tmp_path):
    creds, status = parse_login_file(tmp_path / "nonexistent.txt")
    assert creds is None
    assert status.exists is False
    assert status.valid is False

    partial = tmp_path / "login.txt"
    partial.write_text("login https://bilete.cfrcalatori.ro/: user@example.com\n", encoding="utf-8")
    creds2, status2 = parse_login_file(partial)
    assert creds2 is None
    assert status2.exists is True
    assert status2.valid is False
    assert status2.cfr_configured is False
    assert status2.cfr_masked_email is not None
