/*
 * CFR Buying wizard steps 2..7. Loaded after core.js; exposes functions on CfrApp.
 * SAFETY: this file never activates the final order button or its submit helpers
 * and never submits the order form. Step 7 only fills fields, verifies the zero
 * price label and highlights the final button for the user.
 */
(function () {
  "use strict";

  const A = globalThis.CfrApp;
  if (!A) return;
  const P = A.P;

  function cssEscape(value) {
    if (globalThis.CSS && typeof globalThis.CSS.escape === "function") return globalThis.CSS.escape(value);
    return String(value).replace(/["\\]/g, "\\$&");
  }

  // ------------------------------------------------------------------ modals
  A.visibleModals = function visibleModals() {
    return Array.from(document.querySelectorAll(".modal.show, .modal.in")).filter((el) => A.isVisible(el));
  };

  A.dismissModals = async function dismissModals() {
    for (let round = 0; round < 4; round++) {
      const modals = A.visibleModals();
      if (!modals.length) return;
      for (const modal of modals) {
        const candidates = Array.from(modal.querySelectorAll('[data-dismiss="modal"], .close, button'));
        const preferred =
          candidates.find((b) => P.foldKey(b.textContent || "") === "am inteles") ||
          candidates.find((b) => P.foldKey(b.textContent || "") === "am luat la cunostinta") ||
          candidates.find((b) => P.foldKey(b.textContent || "") === "de acord") ||
          candidates.find((b) => P.foldKey(b.textContent || "") === "ok") ||
          candidates.find((b) => P.foldKey(b.textContent || "") === "inchide") ||
          candidates.find((b) => P.foldKey(b.textContent || "") === "close") ||
          candidates.find((b) => b.hasAttribute("data-dismiss")) ||
          candidates[0];
        if (preferred && !A.isDisabled(preferred)) {
          try {
            A.clickEl(preferred);
          } catch (_err) {}
        }
      }
      await A.sleep(450);
    }
    if (A.visibleModals().length) {
      await A.pauseForUser(
        "manual",
        "close_modal",
        "O fereastră de informare CFR (de exemplu „Condiții de călătorie elevi”) este încă deschisă. Închide-o apasă butonul „Am înțeles”, apoi apasă „Am închis fereastra — continuă”.",
        {
          title: "Închide fereastra din pagina CFR",
          continueLabel: "Am închis fereastra — continuă",
          autoResume: () => A.visibleModals().length === 0
        }
      );
      if (A.visibleModals().length) throw new A.StopError("Fereastra de informare CFR nu s-a închis. Reia comanda.");
    }
  };

  // ------------------------------------------------------------------ click Next and wait for step change
  async function advanceStep(step, btn, opts) {
    const options = opts || {};
    if (!btn) {
      throw new A.StopError("Nu am găsit butonul „Pasul următor” pentru pasul " + step + ". Pagina CFR s-a schimbat; comanda a fost oprită.");
    }
    await A.report("in_progress", options.stage, options.workingMessage);
    A.showWorking(options.workingMessage);
    await A.dismissModals();
    const enabled = await A.waitFor(() => A.isVisible(btn) && !A.isDisabled(btn), {
      timeout: options.enableTimeout || 8000,
      interval: 200
    });
    if (!enabled) {
      await A.pauseForUser("manual", options.stage + "_manual", options.manualMessage, {
        title: options.title || "Pasul " + step + " are nevoie de intervenția ta",
        continueLabel: "Am continuat — verifică",
        autoResume: () => A.visibleStep() !== step
      });
      return A.visibleStep() !== step;
    }
    A.clickEl(btn);
    const changed = await A.waitFor(() => A.visibleStep() !== step, { timeout: options.timeout || 20000, interval: 200 });
    if (!changed) {
      await A.pauseForUser("manual", options.stage + "_manual", options.manualMessage, {
        title: options.title || "Pasul " + step + " nu a avansat",
        continueLabel: "Am continuat — verifică",
        autoResume: () => A.visibleStep() !== step
      });
      return A.visibleStep() !== step;
    }
    return true;
  }
  A.advanceStep = advanceStep;

  // ------------------------------------------------------------------ step 2: class + offer
  function collectClassIndices(step2) {
    const indices = new Set();
    step2.querySelectorAll('[id^="select-class-train-"]').forEach((el) => {
      const m = /^select-class-train-(\d+)$/.exec(el.id || "");
      if (m) indices.add(m[1]);
    });
    step2.querySelectorAll('[id^="div-class-select-train-"]').forEach((el) => {
      const m = /^div-class-select-train-(\d+)$/.exec(el.id || "");
      if (m) indices.add(m[1]);
    });
    step2.querySelectorAll('button[id^="button-train-"]').forEach((el) => {
      const m = /^button-train-(\d+)-(\d+)$/.exec(el.id || "");
      if (m) indices.add(m[1]);
    });
    return Array.from(indices).sort((a, b) => Number(a) - Number(b));
  }

  function isButtonMarkedSelected(btn, hidden) {
    const key = String(btn.getAttribute("data-service-key") || "").trim();
    const classSelected =
      btn.classList.contains("selected") ||
      btn.classList.contains("active") ||
      btn.getAttribute("aria-pressed") === "true";
    if (hidden && key) {
      return String(hidden.value || "").trim() === key || classSelected;
    }
    return classSelected;
  }

  function describeClassOptions(buttons) {
    const parts = buttons.slice(0, 6).map((b) => {
      const k = String(b.getAttribute("data-service-key") || "").trim();
      const t = A.normText(b.getAttribute("title") || b.textContent || "").slice(0, 30);
      return (k ? "[" + k + "]" : "") + (t ? " " + t : "");
    });
    return parts.join(", ").trim().slice(0, 160);
  }

  A.doStep2 = async function doStep2(_job) {
    if (A.visibleStep() !== 2) return;
    await A.dismissModals();
    await A.report("in_progress", "step2_class", "Selectez clasa a 2-a și oferta standard...");
    A.showWorking("Selectez clasa a 2-a și oferta standard...");
    const step2 = document.getElementById("div-current-step-2");
    if (!step2 || !A.isVisible(step2)) return;

    // Wait for async step 2 loading spinner to disappear and controls to mount.
    const step2Ready = await A.waitFor(
      () => {
        if (A.visibleStep() !== 2) return { kind: "left" };
        const loading = document.getElementById("div-loading-step-2");
        if (loading && A.isVisible(loading)) return null;
        const known = A.detectKnownError(step2.innerText || "");
        if (known) return { kind: "error", message: known };
        const idxList = collectClassIndices(step2);
        const std = step2.querySelector("#input-radio-standard");
        if (idxList.length > 0 && std) return { kind: "ready", indices: idxList };
        return null;
      },
      { timeout: 15000, interval: 200 }
    );
    if (step2Ready && step2Ready.kind === "left") return;
    if (step2Ready && step2Ready.kind === "error") {
      await A.pauseForUser(
        "manual",
        "step2_error",
        "CFR a afișat un mesaj la pasul 2: " + step2Ready.message,
        { title: "Mesaj de la CFR", continueLabel: "Am rezolvat — continuă" }
      );
      return;
    }

    const standard = step2.querySelector("#input-radio-standard");
    if (!standard) {
      throw new A.StopError("Site-ul CFR s-a schimbat la pasul selectării clasei (oferta „Călătorie standard” lipsește). Comanda a fost oprită.");
    }
    if (!standard.checked) {
      if (A.isDisabled(standard)) {
        throw new A.StopError("Oferta „Călătorie standard” nu este disponibilă pentru această călătorie. Comanda a fost oprită.");
      }
      A.clickEl(standard);
      await A.waitFor(() => standard.checked, { timeout: 3000, interval: 150 });
      if (!standard.checked) {
        const lab = step2.querySelector('label[for="input-radio-standard"]');
        if (lab) A.clickEl(lab);
        await A.sleep(250);
      }
      if (!standard.checked) {
        throw new A.StopError("Nu am putut selecta oferta „Călătorie standard” la pasul 2. Comanda a fost oprită.");
      }
    }
    await A.dismissModals();

    const sorted = collectClassIndices(step2);
    if (!sorted.length) {
      throw new A.StopError("Site-ul CFR s-a schimbat la pasul selectării clasei (selectoare de clasă lipsă). Comanda a fost oprită.");
    }

    for (const idx of sorted) {
      A.checkCancelled();
      const hidden = document.getElementById("select-class-train-" + idx);
      const container = document.getElementById("div-class-select-train-" + idx) || step2;

      // Case A: visible <select> element with no class buttons.
      let buttons = Array.from(container.querySelectorAll('button[id^="button-train-' + idx + '-"]'));
      if (!buttons.length && container !== step2) {
        buttons = Array.from(container.querySelectorAll("button"));
      }
      if (!buttons.length) {
        buttons = Array.from(step2.querySelectorAll('button[id^="button-train-' + idx + '-"]'));
      }

      if (!buttons.length && hidden && hidden.tagName === "SELECT" && A.isVisible(hidden)) {
        const options = Array.from(hidden.options || []);
        const secondOpt = options.find((opt) => P.classifyClassOption(opt.value, opt.textContent || "") === "second");
        if (!secondOpt) {
          throw new A.StopError("Nu am găsit opțiunea pentru clasa a 2-a la unul dintre segmentele trenului. Comanda a fost oprită.");
        }
        if (secondOpt.disabled && hidden.value !== secondOpt.value) {
          throw new A.StopError("Clasa a 2-a nu este disponibilă pentru unul dintre segmentele trenului. Comanda a fost oprită.");
        }
        if (hidden.value !== secondOpt.value) {
          hidden.value = secondOpt.value;
          hidden.dispatchEvent(new Event("input", { bubbles: true }));
          hidden.dispatchEvent(new Event("change", { bubbles: true }));
          await A.sleep(200);
        }
        if (hidden.value !== secondOpt.value) {
          throw new A.StopError("Nu am putut selecta clasa a 2-a la unul dintre segmentele trenului. Comanda a fost oprită.");
        }
        continue;
      }

      if (!buttons.length) {
        throw new A.StopError("Site-ul CFR s-a schimbat la pasul selectării clasei (butoane de clasă lipsă). Comanda a fost oprită.");
      }

      const classified = buttons.map((b) => {
        const key = String(b.getAttribute("data-service-key") || "").trim();
        const desc = [b.getAttribute("title") || "", b.getAttribute("aria-label") || "", b.textContent || ""].join(" ");
        return { btn: b, key, cls: P.classifyClassOption(key, desc) };
      });
      const secondCandidates = classified.filter((item) => item.cls === "second");

      if (!secondCandidates.length) {
        const diag = describeClassOptions(buttons);
        throw new A.StopError(
          "Nu am găsit opțiunea pentru clasa a 2-a la unul dintre segmentele trenului" +
            (diag ? " (opțiuni vizibile: " + diag + ")" : "") +
            ". Comanda a fost oprită (nu se cumpără la altă clasă)."
        );
      }

      // Priority:
      // 1) Already-selected 2nd class (accept even if disabled — single-class Regio train!).
      // 2) Enabled "B&B" (2nd class with seat reservation — IR).
      // 3) Enabled "N&B" (2nd class without seat reservation — Regio!).
      // 4) Any other enabled 2nd class option (B, B&N, B&0, "Clasa 2", "Clasa 2 fără loc").
      const alreadySelected = secondCandidates.find((item) => isButtonMarkedSelected(item.btn, hidden));
      if (alreadySelected) continue;

      const enabledSeconds = secondCandidates.filter((item) => !A.isDisabled(item.btn));
      if (!enabledSeconds.length) {
        throw new A.StopError("Clasa a 2-a nu este disponibilă pentru unul dintre segmentele trenului. Comanda a fost oprită.");
      }
      const chosen =
        enabledSeconds.find((item) => item.key.toUpperCase() === "B&B") ||
        enabledSeconds.find((item) => item.key.toUpperCase() === "N&B") ||
        enabledSeconds[0];

      const second = chosen.btn;
      A.clickEl(second);
      await A.waitFor(() => isButtonMarkedSelected(second, hidden), { timeout: 4000, interval: 150 });
      if (!isButtonMarkedSelected(second, hidden)) {
        throw new A.StopError("Nu am putut selecta clasa a 2-a la unul dintre segmentele trenului. Comanda a fost oprită.");
      }
    }

    if (!standard.checked) {
      A.clickEl(standard);
      await A.sleep(250);
      if (!standard.checked) {
        throw new A.StopError("Oferta „Călătorie standard” nu a rămas selectată la pasul 2. Comanda a fost oprită.");
      }
    }
    await A.dismissModals();

    const nextBtn = document.getElementById("button-next-step-2");
    await advanceStep(2, nextBtn, {
      stage: "step2_next",
      workingMessage: "Clasa a 2-a este selectată. Trec la pasul următor...",
      manualMessage:
        "Butonul „Pasul următor” de la pasul 2 nu este disponibil. Verifică în pagină să fie bifate „Călătorie standard” și „Clasa a 2-a” pentru toate segmentele, apasă tu „Pasul următor” în pagina CFR, apoi aici pe „Am continuat — verifică”.",
      title: "Pasul 2: clase și oferte"
    });
  };

  // ------------------------------------------------------------------ step 3: passenger counts
  function isFareControl(el) {
    if (!el || !A.isVisible(el)) return false;
    if (el.tagName === "SELECT") return !el.disabled;
    if (el.tagName !== "INPUT") return false;
    const type = String(el.getAttribute("type") || "text").toLowerCase();
    return ["text", "number", "tel"].includes(type);
  }

  function nearestSingleControlRow(control, step3) {
    let node = control.parentElement;
    for (let depth = 0; depth < 4 && node && node !== step3.parentElement && node !== document.body; depth++, node = node.parentElement) {
      const controls = Array.from(node.querySelectorAll('input:not([type="hidden"]):not([type="button"]):not([type="submit"]), select')).filter((el) => A.isVisible(el));
      if (controls.length > 1) break;
      const txt = A.normText(node.innerText || "");
      if (txt) return node;
    }
    return control.closest("[data-ticket-fare-type], .form-group, .row, tr") || control.parentElement;
  }

  function fareTypeOf(control, step3) {
    const row = control.closest("[data-ticket-fare-type]");
    let attr = control.getAttribute("data-ticket-fare-type") || (row && row.getAttribute("data-ticket-fare-type")) || "";
    if (!attr) {
      const m = /^input-ticket-fare-(\d+)-number$/.exec(control.id || "");
      if (m) {
        const div = document.getElementById("div-input-ticket-" + m[1]);
        if (div && div.getAttribute("data-ticket-fare-type")) {
          attr = div.getAttribute("data-ticket-fare-type");
        }
      }
    }
    let labelText = "";
    if (control.id) {
      try {
        const lab = step3.querySelector('label[for="' + cssEscape(control.id) + '"]');
        if (lab) labelText = lab.innerText || lab.textContent || "";
      } catch (_err) {}
    }
    if (!labelText) {
      const scope = nearestSingleControlRow(control, step3);
      if (scope) labelText = (scope.innerText || scope.textContent || "").slice(0, 140);
    }
    const cat = P.classifyFareCategory(attr, labelText);
    if (cat === "scholar") return "ScholarTicket";
    if (cat === "student") return "StudentTicket";
    if (cat === "child") return "ChildTicket";
    if (cat === "adult") return "WholeTicket";
    if (cat === "other") return "OtherTicket";
    return attr || "";
  }

  function fareIndex(input) {
    const m = /^input-ticket-fare-(\d+)-number$/.exec(input.id || "");
    return m ? m[1] : null;
  }

  function findFareButton(input, kind) {
    const idx = fareIndex(input);
    if (idx) {
      const byId = document.getElementById("button-ticket-fare-" + idx + "-" + kind);
      if (byId) return byId;
    }
    const isMore = kind === "more";
    const idRe = isMore ? /(more|plus|add|inc)/i : /(less|minus|sub|dec)/i;
    const textRe = isMore ? /^\s*\+\s*$/ : /^\s*[−\-–]\s*$/;
    const iconSelector = isMore ? ".fa-plus, .bi-plus, .glyphicon-plus" : ".fa-minus, .bi-dash, .glyphicon-minus";

    let scope = input.closest(".input-group") || input.closest(".form-group") || input.parentElement;
    for (let depth = 0; depth < 3 && scope; depth++, scope = scope.parentElement) {
      const buttons = Array.from(scope.querySelectorAll("button")).filter((b) => A.isVisible(b));
      const matched =
        buttons.find((b) => idRe.test(b.id || "")) ||
        buttons.find((b) => textRe.test(b.textContent || "")) ||
        buttons.find((b) => idRe.test((b.getAttribute("aria-label") || "") + " " + (b.getAttribute("title") || ""))) ||
        buttons.find((b) => Boolean(b.querySelector(iconSelector)));
      if (matched) return matched;
      if (scope.querySelectorAll('input:not([type="hidden"]), select').length > 1) break;
    }
    return null;
  }

  function collectFareControls(step3) {
    const contentRoot = document.getElementById("div-current-step-3-content") || step3;

    // Layer 1: exact legacy CFR IDs.
    const exact = Array.from(contentRoot.querySelectorAll("input[id]")).filter(
      (el) => /^input-ticket-fare-\d+-number$/.test(el.id || "") && isFareControl(el)
    );
    if (exact.length) return exact;

    // Layer 2: broader input-ticket IDs.
    const broad = Array.from(contentRoot.querySelectorAll('input[id^="input-ticket" i]')).filter(isFareControl);
    if (broad.length) return broad;

    // Layer 3: container-based controls.
    const containerHits = Array.from(
      contentRoot.querySelectorAll('[data-ticket-fare-type] input, [data-ticket-fare-type] select, [id^="div-input-ticket-"] input, [id^="div-input-ticket-"] select')
    ).filter(isFareControl);
    if (containerHits.length) return Array.from(new Set(containerHits));

    // Layer 4: semantic row fallback (inputs/selects inside rows that classify as fare categories).
    const allControls = Array.from(contentRoot.querySelectorAll("input, select")).filter(isFareControl);
    return allControls.filter((el) => {
      const cat = fareTypeOf(el, step3);
      if (!["ScholarTicket", "StudentTicket", "ChildTicket", "WholeTicket", "OtherTicket"].includes(cat)) {
        return false;
      }
      if (el.tagName === "SELECT") return true;
      const val = String(el.value == null ? "" : el.value).trim();
      const hasButtons = Boolean(findFareButton(el, "more") || findFareButton(el, "less"));
      return hasButtons || /^\d+$/.test(val);
    });
  }

  function describeStep3Controls(step3) {
    const contentRoot = document.getElementById("div-current-step-3-content") || step3;
    const items = Array.from(contentRoot.querySelectorAll("input, select, button"))
      .filter((el) => A.isVisible(el))
      .slice(0, 8)
      .map((el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : ""));
    return items.join(", ").slice(0, 160);
  }

  function readCount(control) {
    const n = parseInt(String(control.value == null ? "" : control.value).trim(), 10);
    return Number.isFinite(n) ? n : NaN;
  }

  async function setControlCount(control, target, label) {
    let cur = readCount(control);
    if (Number.isNaN(cur)) {
      throw new A.StopError("Nu am putut citi numărul de bilete pentru „" + label + "”. Comanda a fost oprită.");
    }
    if (cur === target) return;

    if (control.tagName === "SELECT") {
      control.value = String(target);
      control.dispatchEvent(new Event("input", { bubbles: true }));
      control.dispatchEvent(new Event("change", { bubbles: true }));
      await A.sleep(200);
      await A.dismissModals();
      if (readCount(control) !== target) {
        throw new A.StopError("Nu am putut seta numărul de bilete la " + target + " pentru „" + label + "”. Comanda a fost oprită.");
      }
      return;
    }

    const sampleBtn = findFareButton(control, cur < target ? "more" : "less");
    if (!sampleBtn && !control.readOnly && !control.disabled) {
      setInputValue(control, String(target));
      await A.sleep(200);
      await A.dismissModals();
      if (readCount(control) !== target) {
        throw new A.StopError("Nu am putut seta numărul de bilete la " + target + " pentru „" + label + "”. Comanda a fost oprită.");
      }
      return;
    }

    let guard = 0;
    while (cur !== target && guard < 32) {
      A.checkCancelled();
      const dir = cur < target ? "more" : "less";
      const btn = findFareButton(control, dir);
      if (!btn || A.isDisabled(btn)) {
        throw new A.StopError(
          "Nu am putut " +
            (dir === "more" ? "adăuga" : "scoate") +
            " bilete pentru „" +
            label +
            "”: butonul " +
            (dir === "more" ? "„+”" : "„−”") +
            " lipsește sau este dezactivat. Comanda a fost oprită."
        );
      }
      A.clickEl(btn);
      await A.sleep(230);
      await A.dismissModals();
      let next = readCount(control);
      if (next === cur) {
        await A.sleep(300);
        await A.dismissModals();
        next = readCount(control);
      }
      if (Number.isNaN(next) || next === cur) {
        throw new A.StopError("Numărul de bilete pentru „" + label + "” nu s-a schimbat după apăsarea butonului „+/−”. Comanda a fost oprită.");
      }
      cur = next;
      guard++;
    }
  }

  A.doStep3 = async function doStep3(job) {
    if (A.visibleStep() !== 3) return;
    const target = job.count;
    await A.dismissModals();
    await A.report("in_progress", "step3_passengers", "Aștept încărcarea categoriilor de bilete și selectez " + target + (target === 1 ? " elev" : " elevi") + "...");
    A.showWorking("Aștept încărcarea categoriilor de bilete...");
    const step3 = document.getElementById("div-current-step-3");
    if (!step3 || !A.isVisible(step3)) return;

    // Wait for CFR AJAX loading spinner to disappear and fare controls to render!
    const ready = await A.waitFor(
      () => {
        if (A.visibleStep() !== 3) return { kind: "left" };
        const loading = document.getElementById("div-loading-step-3");
        if (loading && A.isVisible(loading)) return null;
        const contentRoot = document.getElementById("div-current-step-3-content") || step3;
        const known = A.detectKnownError(contentRoot.innerText || "");
        if (known) return { kind: "error", message: known };
        const found = collectFareControls(step3);
        if (found.length > 0) return { kind: "ready", controls: found };
        return null;
      },
      { timeout: 20000, interval: 250 }
    );
    if (!ready) {
      const diag = describeStep3Controls(step3);
      throw new A.StopError(
        "Site-ul CFR s-a schimbat la pasul selectării reducerii (câmpurile pentru numărul de bilete nu au apărut în 20s" +
          (diag ? "; găsit: " + diag : "") +
          "). Comanda a fost oprită."
      );
    }
    if (ready.kind === "left") return;
    if (ready.kind === "error") {
      await A.pauseForUser(
        "manual",
        "step3_error",
        "CFR a afișat un mesaj la pasul 3: " + ready.message,
        { title: "Mesaj de la CFR", continueLabel: "Am rezolvat — continuă" }
      );
      return;
    }

    const fareInputs = ready.controls;
    let scholarInput = fareInputs.find((el) => fareTypeOf(el, step3) === "ScholarTicket") || null;
    if (!scholarInput) {
      const div = document.getElementById("div-input-ticket-3");
      const inp = div && div.querySelector('input[id^="input-ticket-fare-"], input, select');
      if (inp && isFareControl(inp)) scholarInput = inp;
    }
    if (!scholarInput) {
      const diag = describeStep3Controls(step3);
      throw new A.StopError(
        "Site-ul CFR s-a schimbat la pasul selectării reducerii (categoria „Elevi” lipsește" +
          (diag ? "; găsit: " + diag : "") +
          "). Comanda a fost oprită."
      );
    }

    // 1) Reset every other ticket type to zero.
    for (const input of fareInputs) {
      if (input === scholarInput) continue;
      if (readCount(input) !== 0) {
        await setControlCount(input, 0, "altă categorie");
      }
    }

    // 2) Set ScholarTicket count to the number of beneficiaries.
    await setControlCount(scholarInput, target, "Elevi");
    await A.dismissModals();
    await A.sleep(150);
    await A.dismissModals();

    // 3) Strict verification before moving on.
    for (const input of fareInputs) {
      const count = readCount(input);
      if (input === scholarInput) {
        if (count !== target) {
          throw new A.StopError("La pasul 3 nu au rămas exact " + target + (target === 1 ? " bilet" : " bilete") + " la categoria „Elevi”. Comanda a fost oprită.");
        }
      } else if (count !== 0) {
        throw new A.StopError("La pasul 3 au rămas bilete selectate la altă categorie decât „Elevi”. Comanda a fost oprită.");
      }
    }

    const nextBtn = document.getElementById("button-next-step-3");
    await advanceStep(3, nextBtn, {
      stage: "step3_next",
      workingMessage: target + (target === 1 ? " bilet" : " bilete") + " pentru elevi selectate. Trec la verificarea prețului...",
      manualMessage:
        "Butonul „Pasul următor” de la pasul 3 nu este disponibil. Verifică în pagină să fie " +
        target +
        (target === 1 ? " bilet" : " bilete") +
        " la categoria „Elevi” și 0 la toate celelalte categorii, închide eventualele ferestre, apasă „Pasul următor” în pagina CFR, apoi aici pe „Am continuat — verifică”.",
      title: "Pasul 3: numărul și tipul de călători"
    });
  };

  // ------------------------------------------------------------------ step 4: strict 0 Lei guard
  A.doStep4 = async function doStep4(_job) {
    if (A.visibleStep() !== 4) return;
    await A.report("in_progress", "step4_price_check", "Verific suma de plată (trebuie să fie 0 Lei)...");
    A.showWorking("Verific suma de plată...");
    const step4 = document.getElementById("div-current-step-4");
    if (!step4 || !A.isVisible(step4)) return;

    let outcome = null;
    for (;;) {
      A.checkCancelled();
      if (A.visibleStep() !== 4) return;
      outcome = await A.waitFor(
        () => {
          const loading = document.getElementById("div-loading-step-4");
          if (loading && A.isVisible(loading)) return null;
          const content = document.getElementById("div-current-step-4-content") || step4;
          if (!content) return null;
          const txt = content.innerText || "";
          const known = A.detectKnownError(txt);
          if (known) return { kind: "error", message: known };
          const ev = P.evaluateDueText(txt);
          if (ev.status === "zero") return { kind: "zero", ev };
          if (ev.status === "nonzero") return { kind: "nonzero", ev };
          return null;
        },
        { timeout: 25000, interval: 250 }
      );
      if (outcome) break;
      await A.pauseForUser(
        "manual",
        "step4_wait",
        "Suma de plată nu a apărut la pasul 4. Verifică pagina CFR (poate încă se calculează sau a apărut o eroare), apasă „Reîncearcă” după ce pagina este gata.",
        { title: "Suma de plată nu a apărut", continueLabel: "Reîncearcă" }
      );
    }

    if (outcome.kind === "error") {
      await A.pauseForUser(
        "manual",
        "step4_error",
        "CFR a afișat un mesaj la pasul prețului: " + outcome.message + " Rezolvă problema în pagina CFR, apoi apasă „Am rezolvat — continuă”.",
        { title: "Mesaj de la CFR", continueLabel: "Am rezolvat — continuă" }
      );
      return;
    }
    if (outcome.kind === "nonzero") {
      const shown = outcome.ev.raw.join(", ");
      throw new A.StopError(
        "Nu există gratuitate pentru această rută/tren (preț afișat de CFR: " +
          shown +
          " Lei). Comanda a fost oprită imediat și nu s-a emis nimic."
      );
    }
    // Extra strictness: whole visible step 4 must not show a due/total amount > 0.
    const fullEv = P.evaluateDueText(step4.innerText || "");
    if (fullEv.status === "nonzero") {
      throw new A.StopError(
        "Nu există gratuitate pentru această rută/tren (preț afișat de CFR: " +
          fullEv.raw.join(", ") +
          " Lei). Comanda a fost oprită imediat și nu s-a emis nimic."
      );
    }

    const nextBtn = document.getElementById("button-next-step-4");
    await advanceStep(4, nextBtn, {
      stage: "step4_next",
      workingMessage: "Suma de plată este 0 Lei. Trec la pasul contului...",
      manualMessage:
        "Suma de plată este 0 Lei, dar butonul „Pasul următor” de la pasul 4 nu a avansat. Verifică pagina și apasă tu „Pasul următor” în pagina CFR, apoi aici pe „Am continuat — verifică”.",
      title: "Pasul 4: prețul"
    });
  };

  // ------------------------------------------------------------------ step 5: account / login (pause, never auto-fill)
  function loginVisible() {
    const step5 = document.getElementById("div-current-step-5");
    if (!step5 || !A.isVisible(step5)) return false;
    return Boolean(
      A.isVisible(step5.querySelector("#form-login")) ||
        A.isVisible(step5.querySelector("#Password")) ||
        A.isVisible(step5.querySelector("#UserName"))
    );
  }
  A.loginVisible = loginVisible;

  A.doStep5 = async function doStep5(_job) {
    if (A.visibleStep() !== 5) return;
    await A.report("in_progress", "step5_account", "Verific autentificarea în contul CFR...");
    A.showWorking("Verific autentificarea în contul CFR...");

    for (let attempt = 0; attempt < 8; attempt++) {
      A.checkCancelled();
      if (A.visibleStep() !== 5) return;
      const settled = await A.waitFor(
        () => {
          if (A.visibleStep() !== 5) return { kind: "left" };
          if (loginVisible()) return { kind: "login" };
          const loading = document.getElementById("div-loading-step-5");
          if (loading && A.isVisible(loading)) return null;
          const content = document.getElementById("div-current-step-5-content");
          const nextBtn = document.getElementById("button-next-step-5");
          const hasContent = content && ((content.innerText || "").trim().length > 0 || content.children.length > 0);
          if (hasContent && nextBtn) return { kind: "ready" };
          if (nextBtn && !A.isDisabled(nextBtn)) return { kind: "ready" };
          return null;
        },
        { timeout: 20000, interval: 300 }
      );
      if (!settled) {
        await A.pauseForUser(
          "manual",
          "step5_wait",
          "Pagina contului CFR nu s-a încărcat. Verifică ce afișează pagina (de exemplu autentificarea), rezolvă, apoi apasă „Am rezolvat — continuă”.",
          {
            title: "Pagina contului nu s-a încărcat",
            continueLabel: "Am rezolvat — continuă",
            autoResume: () => A.visibleStep() !== 5 || loginVisible()
          }
        );
        continue;
      }
      if (settled.kind === "left") return;
      if (settled.kind === "login") {
        const captchaPresent =
          A.isVisible(document.getElementById("div-recaptcha-v2")) ||
          A.isVisible(document.getElementById("challenge-form")) ||
          A.isVisible(document.getElementById("challenge-running"));
        if (_job && _job.auto_login === true && !A.state.autoLoginTried && !captchaPresent) {
          A.state.autoLoginTried = true;
          let creds = null;
          try {
            creds = await A.requestCfrLogin();
          } catch (_err) {
            creds = null;
          }
          if (creds && creds.ok && creds.email && creds.password) {
            const step5El = document.getElementById("div-current-step-5") || document;
            const form = step5El.querySelector("#form-login") || step5El;
            const userInput = form.querySelector('#UserName, input[type="email"], input[name*="UserName" i], input[name*="Email" i]');
            const passInput = form.querySelector('#Password, input[type="password"]');
            const submitBtn = form.querySelector('button[type="submit"], input[type="submit"], #button-login');
            if (userInput && passInput && submitBtn && !A.isDisabled(submitBtn)) {
              await A.report("in_progress", "step5_auto_login", "Sesiune expirată — încerc autentificarea CFR din login.txt (încercare unică)...");
              A.showWorking("Sesiune expirată — încerc autentificarea CFR (încercare unică)...");
              let emailVal = String(creds.email);
              let passVal = String(creds.password);
              creds.email = "";
              creds.password = "";
              setInputValue(userInput, emailVal);
              setInputValue(passInput, passVal);
              emailVal = "";
              passVal = "";
              A.clickEl(submitBtn);
              const loggedIn = await A.waitFor(() => !loginVisible() || A.visibleStep() !== 5, {
                timeout: 12000,
                interval: 300
              });
              if (loggedIn) continue;
              await A.pauseForUser(
                "login",
                "login_after_attempt",
                "Autentificarea automată (încercare unică din login.txt) nu a reușit. Autentifică-te manual în pagina CFR, apoi comanda continuă automat.",
                "Autentificarea automată din login.txt (încercare unică) nu a reușit. Autentifică-te manual în pagina CFR.",
                {
                  title: "Autentifică-te în CFR",
                  continueLabel: "Am terminat autentificarea — continuă",
                  autoResume: () => !loginVisible() || A.visibleStep() !== 5
                }
              );
              continue;
            }
          }
        }
        await A.pauseForUser(
          "login",
          "login",
          "Ai fost delogat din CFR. Autentifică-te manual în pagina CFR. După ce ești autentificat, comanda continuă automat.",
          "Ai fost delogat din CFR. Autentifică-te manual în pagina CFR.",
          {
            title: "Autentifică-te în CFR",
            continueLabel: "Am terminat autentificarea — continuă",
            autoResume: () => !loginVisible() || A.visibleStep() !== 5
          }
        );
        continue;
      }
      const content = document.getElementById("div-current-step-5-content");
      const known = A.detectKnownError((content && content.innerText) || "");
      if (known) {
        await A.pauseForUser(
          "manual",
          "step5_error",
          "CFR a afișat un mesaj la pasul contului: " + known + " Rezolvă (de exemplu autentifică-te), apoi apasă „Am rezolvat — continuă”.",
          { title: "Mesaj de la CFR", continueLabel: "Am rezolvat — continuă" }
        );
        continue;
      }
      const nextBtn = document.getElementById("button-next-step-5");
      await advanceStep(5, nextBtn, {
        stage: "step5_next",
        workingMessage: "Cont CFR verificat. Trec la confirmarea comenzii...",
        manualMessage:
          "Butonul „Pasul următor” de la pasul 5 nu a avansat. Verifică mesajele din pagină (autentificare, e-mail, telefon), apasă tu „Pasul următor” în pagina CFR, apoi aici pe „Am continuat — verifică”.",
        title: "Pasul 5: contul tău"
      });
      return;
    }
    throw new A.StopError("Pasul contului CFR nu s-a stabilizat după mai multe încercări. Reia comanda din aplicația locală.");
  };

  // ------------------------------------------------------------------ step 6: confirmation
  function checkboxTextFor(cb, root) {
    const parts = [cb.id || "", cb.name || "", cb.getAttribute("aria-label") || ""];
    if (cb.id) {
      try {
        const lab = root.querySelector('label[for="' + cssEscape(cb.id) + '"]');
        if (lab) parts.push(lab.innerText || lab.textContent || "");
      } catch (_err) {}
    }
    const wrap = cb.closest("label");
    if (wrap) parts.push(wrap.innerText || wrap.textContent || "");
    const container = cb.closest(".form-check, .custom-control, .form-group, .checkbox") || cb.parentElement;
    if (container && container.querySelectorAll('input[type="checkbox"]').length === 1) {
      parts.push((container.innerText || container.textContent || "").slice(0, 220));
    }
    return P.foldText(parts.join(" "));
  }

  function acceptRequiredStepCheckboxes(root) {
    if (!root) return 0;
    let clicked = 0;
    const boxes = Array.from(root.querySelectorAll('input[type="checkbox"]'));
    for (const cb of boxes) {
      if (!A.isVisible(cb) || A.isDisabled(cb) || cb.checked) continue;
      const text = checkboxTextFor(cb, root);
      // NEVER rely on ASP.NET data-val-required (added to optional fields like Asistență PRM).
      // Only auto-tick explicit Terms & Conditions checkboxes that pass the forbidden-list check.
      if (!P.shouldAutoCheckCheckbox(text)) continue;
      try {
        A.clickEl(cb);
      } catch (_err) {}
      if (!cb.checked && cb.id) {
        try {
          const lab = root.querySelector('label[for="' + cssEscape(cb.id) + '"]');
          if (lab) A.clickEl(lab);
        } catch (_err) {}
      }
      if (!cb.checked) {
        cb.checked = true;
      }
      cb.dispatchEvent(new Event("input", { bubbles: true }));
      cb.dispatchEvent(new Event("change", { bubbles: true }));
      if (cb.checked) clicked++;
    }
    return clicked;
  }

  function findStep6ConfirmButton(step6) {
    const byId = document.getElementById("button-confirm-selection");
    if (byId && A.isVisible(byId)) return byId;
    const buttons = Array.from(step6.querySelectorAll("button, input[type='button'], input[type='submit']"));
    return (
      buttons.find((b) => {
        if (!A.isVisible(b)) return false;
        const label = P.foldText(b.innerText || b.value || b.textContent || "");
        return /confirm\w*\s+select|rezerva\s+loc/.test(label);
      }) || null
    );
  }

  function findStep6NextButton(step6) {
    const byId = document.getElementById("button-next-step-6");
    if (byId && A.isVisible(byId)) return byId;
    const buttons = Array.from(step6.querySelectorAll("button, input[type='button'], input[type='submit']"));
    return (
      buttons.find((b) => {
        if (!A.isVisible(b)) return false;
        const label = P.foldText((b.innerText || b.value || b.textContent || ""));
        return /pasul urmator|next step|continua/.test(label);
      }) || byId || null
    );
  }

  function describeStep6Diag(step6) {
    const items = [];
    const cbs = Array.from(step6.querySelectorAll('input[type="checkbox"]')).filter((el) => A.isVisible(el));
    if (cbs.length) {
      items.push(
        "checkbox:" +
          cbs
            .slice(0, 4)
            .map((c) => (c.id || "cb") + "=" + (c.checked ? "1" : "0"))
            .join(",")
      );
    }
    const btns = Array.from(step6.querySelectorAll("button")).filter((el) => A.isVisible(el));
    if (btns.length) {
      items.push(
        "btn:" +
          btns
            .slice(0, 4)
            .map((b) => (b.id || A.normText(b.textContent || "").slice(0, 15)) + (A.isDisabled(b) ? "(dis)" : "(en)"))
            .join(",")
      );
    }
    return items.join(" | ").slice(0, 160);
  }

  A.doStep6 = async function doStep6(_job) {
    if (A.visibleStep() !== 6) return;
    await A.report("in_progress", "step6_wait", "Aștept confirmarea CFR...");
    A.showWorking("Aștept confirmarea CFR...");
    const step6 = document.getElementById("div-current-step-6");
    if (!step6 || !A.isVisible(step6)) return;

    let confirmClicked = false;
    let res = null;
    for (;;) {
      A.checkCancelled();
      if (A.visibleStep() !== 6) return;
      await A.dismissModals();
      res = await A.waitFor(
        () => {
          if (A.visibleStep() !== 6) return { kind: "left" };
          const captchaVisible =
            A.isVisible(document.getElementById("div-recaptcha-v2")) ||
            A.isVisible(document.getElementById("challenge-form")) ||
            A.isVisible(document.getElementById("challenge-running"));
          if (captchaVisible) return { kind: "captcha" };
          const content = document.getElementById("div-current-step-6-content") || step6;
          const loading = document.getElementById("div-loading-step-6");
          if (loading && A.isVisible(loading)) return null;
          const txt = (content && content.innerText) || "";
          const known = A.detectKnownError(txt);
          if (known) return { kind: "error", message: known };
          const btn = findStep6NextButton(step6);
          if (btn && !A.isDisabled(btn)) return { kind: "ready" };
          // Auto-accept mandatory confirmation/terms checkboxes (never marketing/newsletter).
          const ticked = acceptRequiredStepCheckboxes(step6);
          if (ticked > 0) {
            const btnAfter = findStep6NextButton(step6);
            if (btnAfter && !A.isDisabled(btnAfter)) return { kind: "ready" };
          }
          // CFR Step 6 requires clicking #button-confirm-selection ONCE to enable #button-next-step-6.
          if (!confirmClicked) {
            const confirmBtn = findStep6ConfirmButton(step6);
            if (confirmBtn && !A.isDisabled(confirmBtn)) {
              return { kind: "need_confirm", btn: confirmBtn };
            }
          }
          return null;
        },
        { timeout: 20000, interval: 300 }
      );
      if (res && res.kind === "need_confirm") {
        confirmClicked = true;
        acceptRequiredStepCheckboxes(step6);
        await A.dismissModals();
        await A.report("in_progress", "step6_confirm_selection", "Confirm selecția pe CFR (pasul 6)...");
        A.showWorking("Confirm selecția pe CFR...");
        A.clickEl(res.btn);
        await A.sleep(350);
        await A.dismissModals();
        continue;
      }
      if (res && res.kind === "captcha") {
        await A.pauseForUser(
          "captcha",
          "captcha",
          "CFR cere o verificare de securitate (CAPTCHA) la pasul 6. Rezolv-o manual în pagina CFR, apoi apasă „Am rezolvat — continuă”.",
          {
            title: "Rezolvă verificarea de securitate CFR",
            continueLabel: "Am rezolvat — continuă",
            autoResume: () =>
              A.visibleStep() !== 6 ||
              (!A.isVisible(document.getElementById("div-recaptcha-v2")) &&
                !A.isVisible(document.getElementById("challenge-form")) &&
                !A.isVisible(document.getElementById("challenge-running")))
          }
        );
        continue;
      }
      if (res) break;
      const diag = describeStep6Diag(step6);
      await A.pauseForUser(
        "manual",
        "step6_wait",
        "Pasul de confirmare CFR nu este gata" +
          (diag ? " (" + diag + ")" : "") +
          ". Verifică ce afișează pagina, rezolvă (de exemplu bifează acordul / autentificarea), apoi apasă „Am continuat — verifică”.",
        {
          title: "Pasul 6: confirmarea",
          continueLabel: "Am continuat — verifică",
          autoResume: () => {
            if (A.visibleStep() !== 6) return true;
            const b = findStep6NextButton(step6);
            return Boolean(b && A.isVisible(b) && !A.isDisabled(b));
          }
        }
      );
    }
    if (res.kind === "left") return;
    if (res.kind === "error") {
      await A.pauseForUser(
        "manual",
        "step6_error",
        "CFR a afișat un mesaj la confirmare: " + res.message + " Rezolvă problema în pagina CFR, apoi apasă „Am rezolvat — continuă”.",
        { title: "Mesaj de la CFR", continueLabel: "Am rezolvat — continuă" }
      );
      return;
    }
    const freshNextBtn = findStep6NextButton(step6);
    await advanceStep(6, freshNextBtn, {
      stage: "step6_next",
      workingMessage: "Confirmarea este gata. Trec la datele călătorilor...",
      manualMessage:
        "Butonul „Pasul următor” de la pasul 6 nu a avansat. Verifică pagina, apasă tu „Pasul următor” în pagina CFR, apoi aici pe „Am continuat — verifică”.",
      title: "Pasul 6: confirmarea",
      timeout: 25000
    });
  };

  // ------------------------------------------------------------------ step 7 helpers
  function isTextEntry(el) {
    if (!el || el.tagName !== "INPUT") return false;
    const type = String(el.getAttribute("type") || "text").toLowerCase();
    return ["text", "tel", "number", "email", "search"].includes(type);
  }

  function fieldLabelFor(el, root) {
    let text = "";
    if (el.id) {
      try {
        const lab = root.querySelector('label[for="' + cssEscape(el.id) + '"]');
        if (lab) text = lab.innerText || lab.textContent || "";
      } catch (_err) {}
    }
    if (!text) {
      const wrap = el.closest("label");
      if (wrap) text = wrap.innerText || wrap.textContent || "";
    }
    if (!text) text = el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("name") || el.id || el.tagName.toLowerCase();
    text = A.normText(text).slice(0, 48);
    return text || "câmp";
  }

  function fieldDescriptor(el, root) {
    const parts = [];
    const push = (value) => {
      if (value) parts.push(String(value).slice(0, 160));
    };
    push(el.getAttribute("name"));
    push(el.id);
    push(el.getAttribute("placeholder"));
    push(el.getAttribute("aria-label"));
    push(el.getAttribute("autocomplete"));
    push(el.getAttribute("data-val-required"));
    if (el.id) {
      try {
        const lab = root.querySelector('label[for="' + cssEscape(el.id) + '"]');
        if (lab) push(lab.innerText || lab.textContent || "");
      } catch (_err) {}
    }
    const wrapping = el.closest("label");
    if (wrapping) push(wrapping.innerText || wrapping.textContent || "");
    // Walk up while the ancestor still contains only this one editable control.
    let node = el.parentElement;
    for (let depth = 0; depth < 4 && node && node !== root.parentElement; depth++, node = node.parentElement) {
      const controls = node.querySelectorAll('input:not([type="hidden"]):not([type="button"]):not([type="submit"]), select, textarea');
      if (controls.length > 1) break;
      node.querySelectorAll("label, legend, .control-label, .form-label, .col-form-label").forEach((lab) => {
        if (lab.contains(el)) return;
        const forAttr = lab.getAttribute("for");
        if (forAttr && el.id && forAttr !== el.id) return;
        push(lab.innerText || lab.textContent || "");
      });
      const own = A.normText(node.innerText || "");
      if (own && own.length <= 140) push(own);
    }
    return parts.join(" | ");
  }

  function unresolvedRequired(root) {
    const out = [];
    const radioGroups = new Map();
    const controls = root.querySelectorAll("input, select, textarea");
    for (const el of controls) {
      if (!A.isVisible(el)) continue;
      if (el.disabled) continue;
      const tag = el.tagName;
      const type = tag === "INPUT" ? String(el.getAttribute("type") || "text").toLowerCase() : "";
      if (tag === "INPUT" && ["hidden", "button", "submit", "reset", "image", "file"].includes(type)) continue;
      const required =
        el.required === true ||
        el.hasAttribute("required") ||
        el.hasAttribute("data-val-required") ||
        el.getAttribute("aria-required") === "true";
      if (type === "radio") {
        if (required) {
          const name = el.name || "_radio_group";
          if (!radioGroups.has(name)) radioGroups.set(name, []);
          radioGroups.get(name).push(el);
        }
        continue;
      }
      if (type === "checkbox") {
        const cbText = checkboxTextFor(el, root);
        if (P.isForbiddenCheckbox(cbText)) continue;
        const cbRequired =
          el.required === true ||
          el.hasAttribute("required") ||
          el.getAttribute("aria-required") === "true" ||
          P.shouldAutoCheckCheckbox(cbText);
        if (!cbRequired || el.readOnly) continue;
        if (!el.checked) out.push(fieldLabelFor(el, root));
        continue;
      }
      if (!required) continue;
      if (el.readOnly) continue;
      const missing = !String(el.value == null ? "" : el.value).trim();
      if (missing) out.push(fieldLabelFor(el, root));
    }
    for (const group of radioGroups.values()) {
      if (!group.some((el) => el.checked)) out.push(fieldLabelFor(group[0], root));
    }
    return out;
  }

  function extractPassengerIndex(el) {
    for (const raw of [el.getAttribute("name") || "", el.id || ""]) {
      let m = /(?:passengers?|travelers?|calatori|calator|pasageri|pasager|persoane|persoana)[^0-9]{0,4}(\d{1,2})/i.exec(raw);
      if (m) return parseInt(m[1], 10);
      m = /\[(\d{1,2})\]/.exec(raw);
      if (m) return parseInt(m[1], 10);
    }
    return null;
  }

  function orderPassengerFields(fields, n) {
    const byIndex = new Array(n).fill(null);
    const seen = new Set();
    let explicitOk = true;
    fields.forEach((f) => {
      const idx = extractPassengerIndex(f.el);
      if (idx == null || idx < 0 || idx >= n || seen.has(idx)) {
        explicitOk = false;
        return;
      }
      seen.add(idx);
      byIndex[idx] = f;
    });
    if (explicitOk && seen.size === n && byIndex.every(Boolean)) return byIndex;
    if (fields.length === n) return fields.slice();
    return null;
  }

  function setInputValue(el, value) {
    try {
      el.focus({ preventScroll: true });
    } catch (_err) {}
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "Unidentified" }));
    try {
      el.blur();
    } catch (_err) {}
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return String(el.value) === String(value);
  }

  function labelsSentence(labels) {
    const shown = labels.slice(0, 4).map((x) => "„" + x + "”").join(", ");
    return shown + (labels.length > 4 ? " +" + (labels.length - 4) + " altele" : "");
  }

  A.fillPassengerFields = async function fillPassengerFields(job, step7) {
    const root = document.getElementById("div-current-step-7-content") || step7;
    const n = job.beneficiaries.length;
    const entries = Array.from(root.querySelectorAll("input, textarea"))
      .filter((el) => isTextEntry(el) && A.isVisible(el) && !el.disabled && !el.readOnly)
      .map((el) => {
        const descriptor = fieldDescriptor(el, root);
        const labelOnly = fieldLabelFor(el, root);
        return { el, cls: P.classifyPassengerField(descriptor, labelOnly) };
      });
    const idFields = entries.filter((f) => f.cls === "id");
    const cnpFields = entries.filter((f) => f.cls === "cnp");
    const firstNameFields = entries.filter((f) => f.cls === "first_name");
    const lastNameFields = entries.filter((f) => f.cls === "last_name");
    const fullNameFields = entries.filter((f) => f.cls === "full_name");

    const manualPrompt = " Completează manual datele în pagina CFR, apoi apasă „Am completat — verifică”.";
    if (idFields.length !== n || cnpFields.length !== n) {
      acceptRequiredStepCheckboxes(root);

    const unresolved = unresolvedRequired(root);
      const classified = idFields.concat(cnpFields);
      const allClassifiedFilled = classified.length > 0 && classified.every((f) => String(f.el.value || "").trim().length > 0);
      if (unresolved.length === 0 && allClassifiedFilled && idFields.length >= n && cnpFields.length >= n) {
        return { ok: true };
      }
      let base;
      if (idFields.length === 0 && cnpFields.length === 0) {
        base = "Nu am găsit câmpurile pentru legitimație și CNP în formularul CFR (pagina s-ar putea să se fi schimbat).";
      } else if (idFields.length === 0) {
        base = "Nu am găsit câmpul pentru numărul legitimației în formularul CFR.";
      } else if (cnpFields.length === 0) {
        base = "Nu am găsit câmpul pentru CNP în formularul CFR.";
      } else {
        base =
          "Formularul CFR are un număr neașteptat de câmpuri pentru legitimație / CNP (găsite " +
          idFields.length +
          " / " +
          cnpFields.length +
          ", așteptate " +
          n +
          " pentru fiecare).";
      }
      const extra = unresolved.length ? " Au rămas și câmpuri obligatorii necompletate: " + labelsSentence(unresolved) + "." : "";
      const fieldDiag = entries
        .slice(0, 6)
        .map((e) => (e.el.id || e.el.getAttribute("name") || e.el.getAttribute("placeholder") || "input").slice(0, 28))
        .join(", ");
      const diagText = fieldDiag ? " (câmpuri vizibile: " + fieldDiag + ")" : "";
      return { ok: false, message: base + diagText + extra + manualPrompt };
    }

    const orderedId = orderPassengerFields(idFields, n);
    const orderedCnp = orderPassengerFields(cnpFields, n);
    if (!orderedId || !orderedCnp) {
      return {
        ok: false,
        message: "Nu am putut asocia automat câmpurile de legitimație / CNP cu elevii din listă." + manualPrompt
      };
    }

    for (let i = 0; i < n; i++) {
      A.checkCancelled();
      const ben = job.beneficiaries[i];
      const okId = setInputValue(orderedId[i].el, ben.id);
      const okCnp = setInputValue(orderedCnp[i].el, ben.cnp);
      if (!okId || !okCnp) {
        return {
          ok: false,
          message: "Nu am putut completa automat toate câmpurile de legitimație / CNP (pentru elevul " + (i + 1) + ")." + manualPrompt
        };
      }
    }
    await A.sleep(200);

    // Verify the browser kept the values (some validators clear or reformat them).
    for (let i = 0; i < n; i++) {
      const ben = job.beneficiaries[i];
      if (String(orderedId[i].el.value) !== String(ben.id)) {
        return {
          ok: false,
          message: "Câmpul pentru legitimație al elevului " + (i + 1) + " nu a păstrat valoarea introdusă automat." + manualPrompt
        };
      }
      if (String(orderedCnp[i].el.value) !== String(ben.cnp)) {
        return {
          ok: false,
          message: "Câmpul pentru CNP al elevului " + (i + 1) + " nu a păstrat valoarea introdusă automat." + manualPrompt
        };
      }
    }

    // Optional auto-fill for first_name / last_name / full_name when provided in cfr.txt.
    const orderedFirst = firstNameFields.length === n ? orderPassengerFields(firstNameFields, n) : null;
    const orderedLast = lastNameFields.length === n ? orderPassengerFields(lastNameFields, n) : null;
    const orderedFull = fullNameFields.length === n ? orderPassengerFields(fullNameFields, n) : null;
    for (let i = 0; i < n; i++) {
      const ben = job.beneficiaries[i];
      const fn = String(ben.first_name || "").trim();
      const ln = String(ben.last_name || "").trim();
      if (orderedFirst && fn && !String(orderedFirst[i].el.value || "").trim()) {
        setInputValue(orderedFirst[i].el, fn);
      }
      if (orderedLast && ln && !String(orderedLast[i].el.value || "").trim()) {
        setInputValue(orderedLast[i].el, ln);
      }
      if (orderedFull && (fn || ln) && !String(orderedFull[i].el.value || "").trim()) {
        setInputValue(orderedFull[i].el, (ln + " " + fn).trim());
      }
    }

    acceptRequiredStepCheckboxes(root);

    const unresolved = unresolvedRequired(root);
    if (unresolved.length) {
      return {
        ok: false,
        message:
          "Au rămas câmpuri obligatorii necompletate automat: " +
          labelsSentence(unresolved) +
          ". Completează-le în pagina CFR (de exemplu numele elevilor, dacă formularul le cere), apoi apasă „Am completat — verifică”."
      };
    }
    return { ok: true };
  };

  // ------------------------------------------------------------------ step 7: passenger data -> READY (STOP)
  A.doStep7 = async function doStep7(job) {
    if (A.visibleStep() !== 7) return;
    await A.report("in_progress", "step7_wait", "Aștept formularul cu datele călătorilor...");
    A.showWorking("Aștept formularul cu datele călătorilor...");
    const step7 = document.getElementById("div-current-step-7");
    if (!step7 || !A.isVisible(step7)) return;

    for (let attempt = 0; attempt < 8; attempt++) {
      A.checkCancelled();
      if (A.visibleStep() !== 7) return;

      const ready = await A.waitFor(
        () => {
          if (A.visibleStep() !== 7) return { kind: "left" };
          const content = document.getElementById("div-current-step-7-content");
          if (!content) return null;
          const loading = document.getElementById("div-loading-step-7");
          const loadingVisible = Boolean(loading && A.isVisible(loading));
          const txt = content.innerText || "";
          if (!loadingVisible) {
            const known = A.detectKnownError(txt);
            if (known) return { kind: "error", message: known };
          }
          if (loadingVisible) return null;
          const controls = content.querySelectorAll("input, select, textarea");
          if (controls.length > 0 && txt.trim().length > 0) return { kind: "form" };
          return null;
        },
        { timeout: 30000, interval: 300 }
      );
      if (!ready) {
        await A.pauseForUser(
          "manual",
          "step7_wait",
          "Formularul călătorilor nu s-a încărcat. Verifică pagina CFR (eroare, sesiune expirată), rezolvă și apasă „Reîncearcă” după ce formularul apare.",
          {
            title: "Formularul nu s-a încărcat",
            continueLabel: "Reîncearcă",
            autoResume: () => A.visibleStep() !== 7 || Boolean(document.querySelector("#div-current-step-7-content input, #div-current-step-7-content select, #div-current-step-7-content textarea"))
          }
        );
        continue;
      }
      if (ready.kind === "left") return;
      if (ready.kind === "error") {
        await A.pauseForUser(
          "manual",
          "step7_error",
          "CFR a afișat un mesaj la pasul 7: " + ready.message + " Rezolvă problema în pagina CFR (de exemplu autentifică-te din nou sau revino la pasul anterior), apoi apasă „Am rezolvat — continuă” pentru a reverifica.",
          { title: "Mesaj de la CFR", continueLabel: "Am rezolvat — continuă" }
        );
        continue;
      }

      // ---- strict payment guard BEFORE filling (abort immediately if button already asks for payment)
      const labelBefore = A.evaluateFinalLabelNow();
      if (labelBefore.reason === "payment") {
        throw new A.StopError(
          "Butonul final al CFR este „" + labelBefore.label + "” (plată), deci comanda nu este gratuită. Comanda a fost oprită fără a trimite nimic."
        );
      }

      // ---- price guard on step 7 (if any due/total phrase is shown, it must be 0)
      const stepPrice = P.evaluateDueText(step7.innerText || "");
      if (stepPrice.status === "nonzero") {
        throw new A.StopError(
          "Nu există gratuitate pentru această rută/tren (preț afișat la pasul final: " +
            stepPrice.raw.join(", ") +
            " Lei). Comanda a fost oprită imediat și nu s-a emis nimic."
        );
      }

      // ---- fill passenger IDs/CNPs first (CFR may only update/reveal the final button label after filling)
      const filled = await A.fillPassengerFields(job, step7);
      if (!filled.ok) {
        await A.pauseForUser("manual", "step7_fields", filled.message, {
          title: "Completează câmpurile rămase",
          continueLabel: "Am completat — verifică"
        });
        continue;
      }

      // ---- final label check after filling; never click the final button
      let labelAfter = A.evaluateFinalLabelNow();
      if (labelAfter.reason === "missing" || labelAfter.reason === "unknown") {
        let settledLabel = null;
        try {
          settledLabel = await A.waitFor(
            () => {
              const li = A.evaluateFinalLabelNow();
              return li.reason !== "missing" && li.reason !== "unknown" ? li : null;
            },
            { timeout: 5000, interval: 250 }
          );
        } catch (err) {
          if (err instanceof A.CancelledError) throw err;
        }
        labelAfter = settledLabel || A.evaluateFinalLabelNow();
      }
      if (!labelAfter.ok) {
        if (labelAfter.reason === "payment") {
          throw new A.StopError("Eticheta butonului final a devenit „" + labelAfter.label + "” (plată). Comanda a fost oprită fără a trimite nimic.");
        }
        await A.pauseForUser(
          "manual",
          "step7_label",
          "Eticheta butonului final CFR este acum „" + (labelAfter.label || "(gol)") + "”, ceea ce nu confirmă o comandă gratuită. Verifică pagina și apasă „Am verificat — continuă” doar dacă butonul este „Finalizează comanda”.",
          { title: "Verifică butonul final", continueLabel: "Am verificat — continuă" }
        );
        continue;
      }
      const priceAfter = P.evaluateDueText(step7.innerText || "");
      if (priceAfter.status === "nonzero") {
        throw new A.StopError(
          "Nu există gratuitate pentru această rută/tren (preț afișat după completare: " +
            priceAfter.raw.join(", ") +
            " Lei). Comanda a fost oprită imediat și nu s-a emis nimic."
        );
      }

      // ---- Read observed schedule times persisted during search step (if any).
      let times = A.state.scheduleTimes || null;
      if (!times) {
        try {
          const rawTimes = sessionStorage.getItem("cfr_times_" + job.job_id);
          if (rawTimes) times = JSON.parse(rawTimes);
        } catch (_err) {}
      }
      if (!times || (!times.departureTime && !times.arrivalTime)) {
        const extracted = P.extractScheduleTimes(step7.innerText || "");
        if (extracted.departureTime || extracted.arrivalTime) times = extracted;
      }

      // ---- READY: report structured summary and STOP. The user presses the final button.
      const label = labelAfter.label;
      const routeText = job.route.from.name + " → " + job.route.to.name;
      const timeText =
        times && times.departureTime
          ? times.arrivalTime
            ? times.departureTime + " – " + times.arrivalTime
            : times.departureTime
          : "";
      const passengers = job.beneficiaries.map((b) => String(b.label || "Elev"));
      const summaryObj = {
        train: job.train.label,
        route: routeText,
        date: job.date.display,
        departure_time: times && times.departureTime ? String(times.departureTime) : "",
        arrival_time: times && times.arrivalTime ? String(times.arrivalTime) : "",
        travel_class: "Clasa a 2-a",
        discount: "Elev / Gratuitate",
        price: "0 Lei",
        passengers,
        final_button_label: label
      };

      const summary =
        "Totul este pregătit (0 Lei): " +
        job.train.label +
        ", " +
        routeText +
        ", " +
        job.date.display +
        (timeText ? ", ora " + timeText : "") +
        ", Clasa a 2-a, Elev / Gratuitate, " +
        job.count +
        (job.count === 1 ? " elev" : " elevi") +
        ". Verifică și apasă tu butonul „" +
        label +
        "”.";
      const overlayText =
        "Tren: " + job.train.label +
        "\nRută: " + routeText +
        "\nData: " + job.date.display +
        (timeText ? "\nOră: " + timeText : "") +
        "\nClasă: Clasa a 2-a" +
        "\nReducere: Elev / Gratuitate" +
        "\nCălători: " + passengers.join(", ") +
        "\nPreț: 0 Lei" +
        "\n\n1. Verifică datele fiecărui elev în formular.\n2. Apasă tu butonul evidențiat „" +
        label +
        "” din pagina CFR.\n3. După confirmare, extensia va marca automat biletul ca emis.";

      await A.report("ready_for_user", "step7_ready", summary, null, { summary: summaryObj });
      A.state.finished = true;
      // Raw secrets are no longer needed in this page's memory (background also drops its copy).
      try {
        if (A.state.job && Array.isArray(A.state.job.beneficiaries)) A.state.job.beneficiaries = [];
      } catch (_err) {}
      A.highlightFinalButton();
      A.renderOverlay("ready", "Totul este pregătit — apasă tu butonul final", overlayText, {
        hideLabel: "Ascunde ghidul",
        showCancel: true
      });

      // Attach a PASSIVE click listener on the final button (NEVER clicking it!)
      // so we can detect AJAX confirmations without page navigation.
      const finalBtn = document.getElementById("button-next-step-7");
      if (finalBtn && typeof finalBtn.addEventListener === "function") {
        finalBtn.addEventListener(
          "click",
          () => {
            A.notifyFinalClicked();
            const jobId = job.job_id;
            let polls = 0;
            const pollTimer = setInterval(() => {
              polls++;
              if (A.state.cancelled || A.state.closed || polls > 90) {
                clearInterval(pollTimer);
                return;
              }
              const conf = P.detectConfirmation(location.href, (document.body && document.body.innerText) || "");
              if (conf && conf.confirmed) {
                clearInterval(pollTimer);
                try {
                  sessionStorage.removeItem("cfr_times_" + jobId);
                } catch (_err) {}
                A.removeHighlight();
                A.renderOverlay(
                  "done",
                  "Bilet emis — comandă confirmată",
                  "CFR a confirmat comanda" +
                    (conf.orderId ? " (cod " + conf.orderId + ")" : "") +
                    ". Emailul oficial va sosi în contul tău CFR.",
                  { hideLabel: "Ascunde panoul", showCancel: false }
                );
                try {
                  chrome.runtime.sendMessage(
                    {
                      type: "job-confirmed",
                      jobId,
                      orderId: conf.orderId || "",
                      confirmationText: "Comandă confirmată pe CFR Călători."
                    },
                    () => {
                      void chrome.runtime.lastError;
                    }
                  );
                } catch (_err) {}
              }
            }, 500);
          },
          { once: true }
        );
      }
      return;
    }
    throw new A.StopError("Formularul călătorilor nu a putut fi pregătit după mai multe încercări. Reia comanda din aplicația locală.");
  };
})();
