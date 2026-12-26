from __future__ import annotations

import pytest

from app.beneficiaries import (
    Beneficiary,
    BeneficiaryError,
    BeneficiaryStore,
    cnp_is_valid,
    mask_cnp,
    mask_id,
    parse_text,
    serialize_entries,
)

_CNP_KEY = "279146358279"


def make_cnp(prefix12: str) -> str:
    assert len(prefix12) == 12 and prefix12.isdigit()
    total = sum(int(a) * int(b) for a, b in zip(prefix12, _CNP_KEY)) % 11
    check = 1 if total == 10 else total
    return prefix12 + str(check)


def test_cnp_century_validation():
    # Leap year 2000 (century 2000 -> digit 5/6) MUST be valid!
    assert cnp_is_valid(make_cnp("500022912345")) is True
    assert cnp_is_valid(make_cnp("608022912345")) is True
    # 1900 is NOT a leap year (century 1900 -> digit 1/2)
    assert cnp_is_valid(make_cnp("100022912345")) is False
    assert cnp_is_valid(make_cnp("196022912345")) is True  # 1996 leap year
    # 1800 is NOT a leap year (century 1800 -> digit 3/4)
    assert cnp_is_valid(make_cnp("300022912345")) is False
    assert cnp_is_valid(make_cnp("396022912345")) is True  # 1896 leap year
    # Foreigners/residents (7/8/9): valid check digit and valid month/day accepted
    assert cnp_is_valid(make_cnp("705051512345")) is True
    assert cnp_is_valid(make_cnp("800022912345")) is True
    # Bad check digit rejected
    good = make_cnp("508051512345")
    bad = good[:-1] + str((int(good[-1]) + 1) % 10)
    assert cnp_is_valid(bad) is False


def test_parse_legacy_two_line_file():
    cnp = make_cnp("508051512345")
    entries = parse_text(f"2345678\n{cnp}\n")
    assert len(entries) == 1
    assert entries[0].label == "Elev 1"
    assert entries[0].id == "2345678"
    assert entries[0].cnp == cnp
    assert entries[0].first_name == ""
    assert entries[0].last_name == ""
    assert entries[0].is_default is False


def test_parse_and_serialize_multiple_with_metadata():
    cnp1 = make_cnp("508051512345")
    cnp2 = make_cnp("609032012345")
    text = (
        "# Ion | nume=Popescu | prenume=Ion | default=1\n"
        "2345678\n"
        f"{cnp1}\n"
        "# Maria\n"
        "AB-98765\n"
        f"{cnp2}\n"
    )
    entries = parse_text(text)
    assert len(entries) == 2
    assert entries[0].label == "Ion"
    assert entries[0].last_name == "Popescu"
    assert entries[0].first_name == "Ion"
    assert entries[0].is_default is True
    assert entries[1].label == "Maria"
    assert entries[1].id == "AB-98765"
    assert entries[1].is_default is False

    serialized = serialize_entries(entries)
    assert "# Ion | nume=Popescu | prenume=Ion | default=1" in serialized
    assert "# Maria\n" in serialized
    assert parse_text(serialized) == entries


def test_parse_multiple_defaults_keeps_only_first():
    cnp1 = make_cnp("508051512345")
    cnp2 = make_cnp("609032012345")
    text = f"# A | default=1\n2345678\n{cnp1}\n# B | default=1\n3456789\n{cnp2}\n"
    entries = parse_text(text)
    assert entries[0].is_default is True
    assert entries[1].is_default is False


def test_store_crud_and_select_tokens(tmp_path):
    store = BeneficiaryStore(tmp_path / "cfr.txt", b"test-secret-key-bytes")
    cnp1 = make_cnp("508051512345")
    cnp2 = make_cnp("609032012345")
    cnp3 = make_cnp("507110412345")

    items = store.add("2345678", cnp1, "Ion", first_name="Ion", last_name="Popescu")
    assert len(items) == 1
    assert items[0]["is_default"] is True  # effective default when none explicit
    ref1 = items[0]["ref"]

    items = store.add("3456789", cnp2, "Maria", first_name="Maria", last_name="Ionescu", is_default=True)
    assert len(items) == 2
    ref2 = items[1]["ref"]
    by_ref = {i["ref"]: i for i in items}
    assert by_ref[ref2]["is_default"] is True
    assert by_ref[ref1]["is_default"] is False

    # Updating metadata preserves ref
    new_ref1, updated = store.update(ref1, label="Ion Nou", first_name="Ionuț", is_default=True)
    assert new_ref1 == ref1
    by_ref = {i["ref"]: i for i in updated}
    assert by_ref[ref1]["label"] == "Ion Nou"
    assert by_ref[ref1]["first_name"] == "Ionuț"
    assert by_ref[ref1]["is_default"] is True
    assert by_ref[ref2]["is_default"] is False

    # Convenience selection tokens
    assert [b.label for b in store.select_for_job(["default"])] == ["Ion Nou"]
    assert [b.label for b in store.select_for_job(["all"])] == ["Ion Nou", "Maria"]

    # Explicit order preserved
    assert [b.label for b in store.select_for_job([ref2, ref1])] == ["Maria", "Ion Nou"]

    # Duplicate rejected
    with pytest.raises(BeneficiaryError):
        store.add("2345678", cnp3, "Dup")

    # Max 12 enforcement
    for idx in range(3, 13):
        cnp_i = make_cnp(f"50805{idx:02d}12345")
        store.add(f"10000{idx:02d}", cnp_i, f"Elev {idx}")
    with pytest.raises(BeneficiaryError):
        store.add("9999999", make_cnp("508052012345"), "Prea mult")

    # Masking hides raw values
    assert "2345678" not in mask_id("2345678")
    assert cnp1 not in mask_cnp(cnp1)

    # Remove
    kept = store.remove(ref2)
    assert len(kept) == 11
    assert all(i["ref"] != ref2 for i in kept)


def test_error_messages_never_leak_secrets():
    bad_id = "12"
    with pytest.raises(BeneficiaryError) as exc:
        parse_text(f"{bad_id}\n{make_cnp('508051512345')}\n")
    assert "508051512345" not in exc.value.message

    bad_cnp = "5080515123450"
    with pytest.raises(BeneficiaryError) as exc2:
        parse_text(f"2345678\n{bad_cnp}\n")
    assert bad_cnp not in exc2.value.message
    assert "2345678" not in exc2.value.message
