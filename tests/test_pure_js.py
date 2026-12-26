from __future__ import annotations

import json
from pathlib import Path

import quickjs

EXT_DIR = Path(__file__).resolve().parent.parent / "extension"
PURE_JS = EXT_DIR / "content" / "pure.js"


def _ctx():
    ctx = quickjs.Context()
    ctx.eval(PURE_JS.read_text(encoding="utf-8"))
    return ctx


def test_due_price_evaluation():
    ctx = _ctx()
    res0 = json.loads(ctx.eval('JSON.stringify(CfrPure.evaluateDueText("Total de plată: 0,00 Lei"))'))
    assert res0["status"] == "zero"

    res_pos = json.loads(ctx.eval('JSON.stringify(CfrPure.evaluateDueText("Aveți de plată: 34.50 Lei"))'))
    assert res_pos["status"] == "nonzero"

    res_missing = json.loads(ctx.eval('JSON.stringify(CfrPure.evaluateDueText("Se calculează tariful..."))'))
    assert res_missing["status"] == "missing"


def test_final_label_guard():
    ctx = _ctx()
    assert json.loads(ctx.eval('JSON.stringify(CfrPure.evaluateFinalLabel("Finalizează comanda"))'))["ok"] is True
    assert json.loads(ctx.eval('JSON.stringify(CfrPure.evaluateFinalLabel("Emite bilete"))'))["ok"] is True
    assert json.loads(ctx.eval('JSON.stringify(CfrPure.evaluateFinalLabel("Pasul următor"))'))["ok"] is True
    pay = json.loads(ctx.eval('JSON.stringify(CfrPure.evaluateFinalLabel("Spre plată"))'))
    assert pay["ok"] is False and pay["reason"] == "payment"
    assert json.loads(ctx.eval('JSON.stringify(CfrPure.evaluateFinalLabel(""))'))["ok"] is False


def test_train_matching():
    ctx = _ctx()
    assert ctx.eval('CfrPure.matchesTrain("R 18401 Râmnicu Sărat - Focșani", {category:"R", number:"18401"}, false)') is True
    assert ctx.eval('CfrPure.matchesTrain("R18401", {category:"R", number:"18401"}, false)') is True
    assert ctx.eval('CfrPure.matchesTrain("IR 18401", {category:"R", number:"18401"}, false)') is False
    assert ctx.eval('CfrPure.matchesTrain("18401", {category:"R", number:"18401"}, true)') is True


def test_passenger_field_classification():
    ctx = _ctx()
    assert ctx.eval('CfrPure.classifyPassengerField("ID elev")') == "id"
    assert ctx.eval('CfrPure.classifyPassengerField("Nr. legitimație")') == "id"
    assert ctx.eval('CfrPure.classifyPassengerField("ScholarId")') == "id"
    assert ctx.eval('CfrPure.classifyPassengerField("txtIdElev0")') == "id"
    assert ctx.eval('CfrPure.classifyPassengerField("input_0", "ID")') == "id"
    assert ctx.eval('CfrPure.classifyPassengerField("CNP")') == "cnp"
    assert ctx.eval('CfrPure.classifyPassengerField("Cod numeric personal")') == "cnp"
    assert ctx.eval('CfrPure.classifyPassengerField("txtCNP0")') == "cnp"
    assert ctx.eval('CfrPure.classifyPassengerField("PersonalNumericCode")') == "cnp"
    assert ctx.eval('CfrPure.classifyPassengerField("CodNumericPersonal")') == "cnp"
    assert ctx.eval('CfrPure.classifyPassengerField("Nume")') == "last_name"
    assert ctx.eval('CfrPure.classifyPassengerField("Prenume")') == "first_name"
    assert ctx.eval('CfrPure.classifyPassengerField("Nume și prenume")') == "full_name"
    # Negative checks so login/route fields are never misclassified as passenger names
    assert ctx.eval('CfrPure.classifyPassengerField("UserName")') == "unknown"
    assert ctx.eval('CfrPure.classifyPassengerField("Nume utilizator")') == "unknown"
    assert ctx.eval('CfrPure.classifyPassengerField("email")') == "unknown"
    assert ctx.eval('CfrPure.classifyPassengerField("Telefon")') == "unknown"
    assert ctx.eval('CfrPure.classifyPassengerField("Stație plecare")') == "unknown"


def test_confirmation_detection():
    ctx = _ctx()
    ok = json.loads(
        ctx.eval(
            'JSON.stringify(CfrPure.detectConfirmation("https://bilete.cfrcalatori.ro/ro-RO/Confirmare", '
            '"Comanda dumneavoastră a fost finalizată! Cod comandă: CFR-98765"))'
        )
    )
    assert ok["confirmed"] is True
    assert ok["orderId"] == "CFR-98765"

    bad = json.loads(
        ctx.eval(
            'JSON.stringify(CfrPure.detectConfirmation("https://bilete.cfrcalatori.ro/ro-RO/Buying", '
            '"Completați datele călătorilor"))'
        )
    )
    assert bad["confirmed"] is False

    neg = json.loads(
        ctx.eval(
            'JSON.stringify(CfrPure.detectConfirmation("https://bilete.cfrcalatori.ro/ro-RO/Confirmare", '
            '"Eroare la comandă: plata a eșuat"))'
        )
    )
    assert neg["confirmed"] is False


def test_schedule_times_extraction():
    ctx = _ctx()
    t = json.loads(ctx.eval('JSON.stringify(CfrPure.extractScheduleTimes("R 18401 08:15 → 09:05 (50 min)"))'))
    assert t["departureTime"] == "08:15"
    assert t["arrivalTime"] == "09:05"


def test_classify_class_option():
    ctx = _ctx()
    # IR and Regio 2nd class variants (including live CFR R 18401 keys!)
    assert ctx.eval('CfrPure.classifyClassOption("B&B", "Clasa a 2-a")') == "second"
    assert ctx.eval('CfrPure.classifyClassOption("N&B", "")') == "second"
    assert ctx.eval('CfrPure.classifyClassOption("B&N", "Clasa 2")') == "second"
    assert ctx.eval('CfrPure.classifyClassOption("B", "Clasa 2 fără loc")') == "second"
    assert ctx.eval('CfrPure.classifyClassOption("B&0", "2")') == "second"
    assert ctx.eval('CfrPure.classifyClassOption("", "Cl. 2")') == "second"
    assert ctx.eval('CfrPure.classifyClassOption("", "Clasa II")') == "second"
    assert ctx.eval('CfrPure.classifyClassOption("", "2")') == "second"
    assert ctx.eval('CfrPure.classifyClassOption("", "Second class")') == "second"
    # Strict 1st class rejection
    assert ctx.eval('CfrPure.classifyClassOption("N&A", "")') == "first"
    assert ctx.eval('CfrPure.classifyClassOption("A&A", "Clasa 1")') == "first"
    assert ctx.eval('CfrPure.classifyClassOption("A", "Clasa I")') == "first"
    assert ctx.eval('CfrPure.classifyClassOption("", "Clasa 1")') == "first"
    assert ctx.eval('CfrPure.classifyClassOption("", "First class")') == "first"
    # Sleeper / couchette rejection (exact live CFR R 18401 keys!)
    assert ctx.eval('CfrPure.classifyClassOption("BC4&B", "")') == "sleeper"
    assert ctx.eval('CfrPure.classifyClassOption("BC6&B", "")') == "sleeper"
    assert ctx.eval('CfrPure.classifyClassOption("WLS&A", "")') == "sleeper"
    assert ctx.eval('CfrPure.classifyClassOption("WLA&A", "")') == "sleeper"
    assert ctx.eval('CfrPure.classifyClassOption("C&C", "Cușetă 4 locuri")') == "sleeper"
    assert ctx.eval('CfrPure.classifyClassOption("", "Vagon de dormit")') == "sleeper"
    assert ctx.eval('CfrPure.classifyClassOption("B&B", "Business")') == "sleeper"


def test_classify_fare_category():
    ctx = _ctx()
    assert ctx.eval('CfrPure.classifyFareCategory("ScholarTicket", "")') == "scholar"
    assert ctx.eval('CfrPure.classifyFareCategory("", "Elevi")') == "scholar"
    assert ctx.eval('CfrPure.classifyFareCategory("", "Bilet elev (gratuitate)")') == "scholar"
    assert ctx.eval('CfrPure.classifyFareCategory("StudentTicket", "Studenți")') == "student"
    assert ctx.eval('CfrPure.classifyFareCategory("", "Adulți")') == "adult"
    assert ctx.eval('CfrPure.classifyFareCategory("", "Copii")') == "child"
    assert ctx.eval('CfrPure.classifyFareCategory("", "Pensionari")') == "other"


def test_prm_and_optional_checkboxes_never_auto_checked():
    ctx = _ctx()
    # Forbidden / optional checkboxes MUST NEVER be auto-checked!
    for label in [
        "Asistență PRM",
        "Solicit asistență PRM (persoane cu mobilitate redusă)",
        "HasPrmAssistance",
        "checkbox-prm",
        "Salvează în preferințe",
        "Doresc factură fiscală",
        "Abonează-te la newsletter",
        "Acord comunicări comerciale și marketing",
        "Transport bicicletă",
    ]:
        assert ctx.eval(f'CfrPure.shouldAutoCheckCheckbox("{label}")') is False, f"Must reject: {label}"
        assert ctx.eval(f'CfrPure.isForbiddenCheckbox("{label}")') is True, f"Must mark forbidden: {label}"

    # Explicit Terms & Conditions MUST be accepted
    assert ctx.eval('CfrPure.shouldAutoCheckCheckbox("Am citit și sunt de acord cu Termenii și condițiile")') is True
    assert ctx.eval('CfrPure.shouldAutoCheckCheckbox("Sunt de acord cu regulamentul de călătorie")') is True
    assert ctx.eval('CfrPure.shouldAutoCheckCheckbox("I agree to the Terms and Conditions")') is True


def test_all_extension_js_files_parse_cleanly():
    js_files = sorted(EXT_DIR.rglob("*.js"))
    assert js_files
    for js_file in js_files:
        ctx = quickjs.Context()
        # Wrap in a function so parsing checks full syntax without executing top-level DOM/chrome APIs.
        source = js_file.read_text(encoding="utf-8")
        ctx.eval(f"(function() {{\n{source}\n}});")
