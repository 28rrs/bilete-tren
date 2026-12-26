/* Zero-scroll 3-view Apple Liquid Glass UI for Bilete CFR Elevi. Zero inline styles, zero secret logging. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const VIEWS = ["passengers", "trip", "confirm"];

  const els = {
    jobsBadge: $("jobsBadge"),
    jobsBadgeText: $("jobsBadgeText"),
    jobsBadgeCount: $("jobsBadgeCount"),
    secretsBadge: $("secretsBadge"),
    secretsBadgeText: $("secretsBadgeText"),
    connectionBadge: $("connectionBadge"),
    connectionText: $("connectionText"),

    navStepPassengers: $("navStepPassengers"),
    navStepTrip: $("navStepTrip"),
    navStepConfirm: $("navStepConfirm"),

    peoplePanel: $("peoplePanel"),
    searchPanel: $("searchPanel"),
    confirmPanel: $("confirmPanel"),

    nextToTripBtn: $("nextToTripBtn"),
    stagePassengersHint: $("stagePassengersHint"),
    tripPassengersChip: $("tripPassengersChip"),
    backToPassengersBtn: $("backToPassengersBtn"),
    nextToConfirmBtn: $("nextToConfirmBtn"),
    backToTripBtn: $("backToTripBtn"),

    sheetBackdrop: $("sheetBackdrop"),
    pairingPanel: $("pairingPanel"),
    pairingSummary: $("pairingSummary"),
    togglePairingBtn: $("togglePairingBtn"),
    pairingCode: $("pairingCode"),
    copyCodeBtn: $("copyCodeBtn"),

    toolsDrawer: $("toolsDrawer"),
    closeToolsBtn: $("closeToolsBtn"),
    timetableStatsPill: $("timetableStatsPill"),
    secretsGrid: $("secretsGrid"),
    aliasForm: $("aliasForm"),
    aliasInput: $("aliasInput"),
    aliasStationInput: $("aliasStationInput"),
    aliasAddBtn: $("aliasAddBtn"),
    aliasMessage: $("aliasMessage"),
    aliasList: $("aliasList"),
    recentTrainsEmpty: $("recentTrainsEmpty"),
    recentTrainsList: $("recentTrainsList"),

    jobsPanel: $("jobsPanel"),
    closeJobsBtn: $("closeJobsBtn"),
    jobsCount: $("jobsCount"),
    jobsMessage: $("jobsMessage"),
    jobsEmpty: $("jobsEmpty"),
    jobsList: $("jobsList"),

    beneficiaryCount: $("beneficiaryCount"),
    selectDefaultBtn: $("selectDefaultBtn"),
    selectAllBtn: $("selectAllBtn"),
    selectNoneBtn: $("selectNoneBtn"),
    beneficiariesMessage: $("beneficiariesMessage"),
    beneficiariesEmpty: $("beneficiariesEmpty"),
    beneficiaryList: $("beneficiaryList"),

    editBeneficiaryBox: $("editBeneficiaryBox"),
    editBeneficiaryForm: $("editBeneficiaryForm"),
    editLabel: $("editLabel"),
    editLastName: $("editLastName"),
    editFirstName: $("editFirstName"),
    editId: $("editId"),
    editCnp: $("editCnp"),
    editDefault: $("editDefault"),
    editBeneficiaryMessage: $("editBeneficiaryMessage"),
    saveEditBtn: $("saveEditBtn"),
    cancelEditBtn: $("cancelEditBtn"),
    cancelEditBtn2: $("cancelEditBtn2"),

    addPersonDetails: $("addPersonDetails"),
    addBeneficiaryForm: $("addBeneficiaryForm"),
    addLabel: $("addLabel"),
    addLastName: $("addLastName"),
    addFirstName: $("addFirstName"),
    addId: $("addId"),
    addCnp: $("addCnp"),
    addDefault: $("addDefault"),
    addBeneficiaryBtn: $("addBeneficiaryBtn"),
    addBeneficiaryMessage: $("addBeneficiaryMessage"),

    searchForm: $("searchForm"),
    quickInput: $("quickInput"),
    quickApplyBtn: $("quickApplyBtn"),
    originInput: $("originInput"),
    originList: $("originList"),
    swapRouteBtn: $("swapRouteBtn"),
    destinationInput: $("destinationInput"),
    destinationList: $("destinationList"),
    dateChips: $("dateChips"),
    dateInput: $("dateInput"),
    datePicker: $("datePicker"),
    dateHint: $("dateHint"),
    trainInput: $("trainInput"),
    operatorSelect: $("operatorSelect"),
    classSelect: $("classSelect"),
    discountSelect: $("discountSelect"),
    tripMessage: $("tripMessage"),

    previewBox: $("previewBox"),
    previewTrainBadge: $("previewTrainBadge"),
    previewStateTag: $("previewStateTag"),
    previewFrom: $("previewFrom"),
    previewTo: $("previewTo"),
    previewDate: $("previewDate"),
    previewOperator: $("previewOperator"),
    previewRules: $("previewRules"),
    previewPassengers: $("previewPassengers"),
    previewWarnings: $("previewWarnings"),
    autoLoginToggle: $("autoLoginToggle"),
    autoLoginHint: $("autoLoginHint"),
    screenshotToggle: $("screenshotToggle"),
    previewBtn: $("previewBtn"),
    prepareBtn: $("prepareBtn"),
    searchMessage: $("searchMessage"),

    liveOrderStrip: $("liveOrderStrip"),
    liveOrderTitle: $("liveOrderTitle"),
    liveOrderBadge: $("liveOrderBadge"),
    liveOrderMsg: $("liveOrderMsg"),
    openJobsFromStripBtn: $("openJobsFromStripBtn"),
    newTicketBtn: $("newTicketBtn"),

    toast: $("toast")
  };

  const VIEW_PANELS = {
    passengers: els.peoplePanel,
    trip: els.searchPanel,
    confirm: els.confirmPanel
  };

  const VIEW_TABS = {
    passengers: els.navStepPassengers,
    trip: els.navStepTrip,
    confirm: els.navStepConfirm
  };

  const STATUS_LABELS = {
    queued: "În așteptare",
    claimed: "Preluată",
    in_progress: "Se pregătește",
    action_required: "Are nevoie de tine",
    ready_for_user: "Gata — apasă final",
    failed: "Oprită",
    cancelled: "Anulată",
    completed: "Bilet emis"
  };

  const READY_STEPS = [
    "Deschide tabul CFR din Brave. Datele sunt completate și butonul final este evidențiat cu verde.",
    "Verifică datele și apasă tu butonul final „Finalizează comanda”.",
    "După confirmare, extensia marchează automat biletul ca emis."
  ];

  const ACTION_GUIDANCE = {
    captcha: "CFR cere verificare de securitate. Rezolv-o manual în Brave; extensia nu ocolește CAPTCHA.",
    login: "Autentifică-te manual în tabul CFR din Brave. Apoi comanda continuă automat.",
    manual: "Urmărește instrucțiunile afișate în tabul CFR și apasă butonul de continuare."
  };

  const FIELD_INPUTS = {
    train: els.trainInput,
    origin: els.originInput,
    destination: els.destinationInput,
    route: els.originInput,
    date: els.dateInput
  };

  const state = {
    view: "passengers",
    meta: null,
    secrets: null,
    lastPreview: null,
    lastCreatedKey: null,
    lastCreatedJobId: null,
    previewBusy: false,
    submitting: false,
    adding: false,
    editingRef: null,
    savingEdit: false,
    beneficiaries: [],
    beneficiariesError: null,
    fileExists: false,
    selected: new Set(),
    knownRefs: new Set(),
    jobs: [],
    jobsSig: "",
    jobsLoadError: false,
    openSheet: null, // null | "pairing" | "tools" | "jobs"
    pairingDismissed: false,
    lastConnected: false,
    pollTimer: null,
    toastTimer: null,
    recentTrainsSig: ""
  };

  // ------------------------------------------------------------------ helpers
  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function clear(target) {
    while (target.firstChild) target.removeChild(target.firstChild);
  }

  function showMessage(target, text, kind) {
    if (!target) return;
    if (!text) {
      target.hidden = true;
      target.textContent = "";
      target.className = "message";
      return;
    }
    target.hidden = false;
    target.textContent = text;
    target.className = "message" + (kind ? " " + kind : "");
  }

  function showToast(text) {
    els.toast.textContent = text;
    els.toast.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      els.toast.hidden = true;
      state.toastTimer = null;
    }, 3000);
  }

  function postAppEvent(type) {
    try {
      window.postMessage({ source: "cfr-free-app", type }, window.location.origin);
    } catch (_err) {}
  }

  async function api(path, options) {
    const opts = options || {};
    const headers = { "X-App-Request": "1" };
    const init = {
      method: opts.method || "GET",
      headers,
      cache: "no-store",
      credentials: "same-origin"
    };
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }
    let response;
    try {
      response = await fetch(path, init);
    } catch (_err) {
      const err = new Error("Serverul local nu răspunde.");
      err.code = "network";
      throw err;
    }
    let data = null;
    try {
      data = await response.json();
    } catch (_err) {
      data = null;
    }
    if (!response.ok) {
      const info = data && data.error ? data.error : {};
      const err = new Error(
        typeof info.message === "string" && info.message
          ? info.message
          : "Cerere eșuată (cod " + response.status + ")."
      );
      err.status = response.status;
      err.code = info.code || "http_error";
      err.field = info.field || null;
      err.suggestions = Array.isArray(info.suggestions) ? info.suggestions : [];
      throw err;
    }
    return data;
  }

  // ------------------------------------------------------------------ overlay sheets
  function syncSheetUI() {
    const active = state.openSheet;
    els.pairingPanel.hidden = active !== "pairing";
    els.toolsDrawer.hidden = active !== "tools";
    els.jobsPanel.hidden = active !== "jobs";
    els.sheetBackdrop.hidden = active === null;
    els.connectionBadge.setAttribute("aria-expanded", active === "pairing" ? "true" : "false");
    els.secretsBadge.setAttribute("aria-expanded", active === "tools" ? "true" : "false");
    els.jobsBadge.setAttribute("aria-expanded", active === "jobs" ? "true" : "false");
  }

  function openSheet(name) {
    if (state.openSheet === name) {
      closeAllSheets();
      return;
    }
    state.openSheet = name;
    syncSheetUI();
    if (name === "tools") loadSecretsAndTools();
    if (name === "jobs") refreshJobs();
  }

  function closeAllSheets() {
    if (state.openSheet === "pairing" && !state.lastConnected) {
      state.pairingDismissed = true;
    }
    state.openSheet = null;
    syncSheetUI();
  }

  // ------------------------------------------------------------------ zero-scroll wizard transitions
  function updateProgressTabs() {
    const curIdx = VIEWS.indexOf(state.view);
    VIEWS.forEach((v, idx) => {
      const tab = VIEW_TABS[v];
      tab.classList.toggle("is-current", idx === curIdx);
      tab.classList.toggle("is-done", idx < curIdx);
      if (idx === curIdx) tab.setAttribute("aria-current", "step");
      else tab.removeAttribute("aria-current");
    });
  }

  function goToView(target, directionOverride) {
    if (!VIEW_PANELS[target]) return;
    if (target === "trip" && state.selected.size === 0) {
      showMessage(els.beneficiariesMessage, "Selectează cel puțin un pasager pentru a continua.", "");
      return;
    }
    const prevIdx = VIEWS.indexOf(state.view);
    const nextIdx = VIEWS.indexOf(target);
    const direction = directionOverride || (nextIdx >= prevIdx ? "forward" : "backward");

    VIEWS.forEach((v) => {
      const panel = VIEW_PANELS[v];
      panel.classList.remove("enter-forward", "enter-backward", "is-active");
      panel.hidden = v !== target;
    });

    const nextPanel = VIEW_PANELS[target];
    nextPanel.hidden = false;
    // Force reflow so the CSS transition replays smoothly without using inline styles.
    void nextPanel.offsetWidth;
    nextPanel.classList.add("is-active", direction === "forward" ? "enter-forward" : "enter-backward");

    state.view = target;
    updateProgressTabs();

    if (target === "confirm") {
      if (state.lastPreview && state.lastPreview.key === payloadKey(fieldPayload())) {
        renderVerifiedPreview(state.lastPreview.data);
      } else {
        updateDraftSummary();
      }
      updatePrepareButton();
    }
  }

  // ------------------------------------------------------------------ date sync
  function roToIso(ro) {
    const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(String(ro || "").trim());
    return m ? m[3] + "-" + m[2] + "-" + m[1] : "";
  }

  function isoToRo(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
    return m ? m[3] + "." + m[2] + "." + m[1] : "";
  }

  function updateActiveDateChip() {
    const current = els.dateInput.value.trim();
    els.dateChips.querySelectorAll("button.chip").forEach((btn) => {
      btn.classList.toggle("chip-active", Boolean(current && btn.dataset.display === current));
    });
  }

  function syncPickerFromText() {
    const iso = roToIso(els.dateInput.value);
    if (iso) els.datePicker.value = iso;
    updateActiveDateChip();
  }

  function syncTextFromPicker() {
    const ro = isoToRo(els.datePicker.value);
    if (ro) {
      els.dateInput.value = ro;
      updateActiveDateChip();
      invalidatePreview();
    }
  }

  function initDateChips(meta) {
    clear(els.dateChips);
    const dates = Array.isArray(meta.dates) ? meta.dates : [];
    for (const item of dates) {
      const display = String(item.display || "");
      const label = String(item.label || "");
      if (!display) continue;
      const btn = node("button", "chip", label + " · " + display.slice(0, 5));
      btn.type = "button";
      btn.title = display;
      btn.dataset.display = display;
      btn.addEventListener("click", () => {
        els.dateInput.value = display;
        syncPickerFromText();
        invalidatePreview();
      });
      els.dateChips.appendChild(btn);
    }
    if (meta.today && meta.max_date) {
      const minIso = roToIso(meta.today);
      const maxIso = roToIso(meta.max_date);
      if (minIso) els.datePicker.min = minIso;
      if (maxIso) els.datePicker.max = maxIso;
      els.dateHint.textContent = "Disponibil " + meta.today + " – " + meta.max_date;
    }
    if (!els.dateInput.value.trim() && dates.length > 0) {
      const tomorrow = dates.find((d) => d.offset === 1) || dates[0];
      if (tomorrow && tomorrow.display) {
        els.dateInput.value = tomorrow.display;
        syncPickerFromText();
      }
    }
    updateActiveDateChip();
    updateDraftSummary();
  }

  function initOperatorSelect(meta) {
    const ops = Array.isArray(meta.operators) ? meta.operators : [];
    if (!ops.length) return;
    clear(els.operatorSelect);
    for (const op of ops) {
      const opt = document.createElement("option");
      opt.value = String(op.id || "cfr");
      opt.textContent = op.implemented ? String(op.name || op.id) : String(op.name || op.id) + " (curând)";
      opt.disabled = !op.implemented;
      if (op.id === "cfr") opt.selected = true;
      els.operatorSelect.appendChild(opt);
    }
  }

  // ------------------------------------------------------------------ autocomplete
  function attachAutocomplete(inputEl, listEl) {
    let timer = null;
    let seq = 0;
    let items = [];
    let activeIdx = -1;

    function close() {
      items = [];
      activeIdx = -1;
      listEl.hidden = true;
      clear(listEl);
      inputEl.setAttribute("aria-expanded", "false");
    }

    function pick(name) {
      inputEl.value = name;
      close();
      invalidatePreview();
    }

    function render(stations) {
      items = stations;
      activeIdx = -1;
      clear(listEl);
      if (!stations.length) {
        close();
        return;
      }
      stations.forEach((st, idx) => {
        const li = node("li", "ac-item");
        li.setAttribute("role", "option");
        li.appendChild(node("span", "", st.name));
        if (st.important) li.appendChild(node("span", "ac-star", "★"));
        li.addEventListener("mousedown", (event) => {
          event.preventDefault();
          pick(st.name);
        });
        listEl.appendChild(li);
      });
      listEl.hidden = false;
      inputEl.setAttribute("aria-expanded", "true");
    }

    function highlight(nextIdx) {
      const nodes = listEl.querySelectorAll(".ac-item");
      if (!nodes.length) return;
      activeIdx = (nextIdx + nodes.length) % nodes.length;
      nodes.forEach((el, idx) => el.classList.toggle("ac-active", idx === activeIdx));
      if (nodes[activeIdx]) nodes[activeIdx].scrollIntoView({ block: "nearest" });
    }

    async function fetchSuggestions(query) {
      const mySeq = ++seq;
      if (query.trim().length < 2) {
        close();
        return;
      }
      try {
        const data = await api("/api/stations?q=" + encodeURIComponent(query) + "&limit=8");
        if (mySeq !== seq) return;
        render(Array.isArray(data.stations) ? data.stations : []);
      } catch (_err) {
        if (mySeq === seq) close();
      }
    }

    inputEl.addEventListener("input", () => {
      invalidatePreview();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => fetchSuggestions(inputEl.value), 150);
    });

    inputEl.addEventListener("keydown", (event) => {
      if (listEl.hidden || !items.length) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        highlight(activeIdx + 1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        highlight(activeIdx - 1);
      } else if (event.key === "Enter" && activeIdx >= 0 && items[activeIdx]) {
        event.preventDefault();
        pick(items[activeIdx].name);
      } else if (event.key === "Escape") {
        close();
      }
    });

    inputEl.addEventListener("blur", () => {
      setTimeout(close, 120);
    });
  }

  // ------------------------------------------------------------------ state & summary
  function fieldPayload() {
    return {
      train: els.trainInput.value.trim(),
      origin: els.originInput.value.trim(),
      destination: els.destinationInput.value.trim(),
      date: els.dateInput.value.trim(),
      operator: els.operatorSelect.value || "cfr",
      travel_class: parseInt(els.classSelect.value || "2", 10) || 2,
      discount: els.discountSelect.value || "elev"
    };
  }

  function hasIndividualFields() {
    const p = fieldPayload();
    return Boolean(p.train || p.origin || p.destination);
  }

  function selectedBeneficiaries() {
    return state.beneficiaries.filter((item) => state.selected.has(item.ref));
  }

  function selectedRefs() {
    return selectedBeneficiaries().map((item) => item.ref);
  }

  function payloadKey(payload) {
    return JSON.stringify(payload);
  }

  function currentOrderKey() {
    return (
      payloadKey(fieldPayload()) +
      "|" +
      selectedRefs().join(",") +
      "|" +
      (els.autoLoginToggle.checked ? "1" : "0") +
      "|" +
      (els.screenshotToggle.checked ? "1" : "0")
    );
  }

  function clearInvalidMarks() {
    for (const el of [els.quickInput, els.trainInput, els.originInput, els.destinationInput, els.dateInput]) {
      el.removeAttribute("aria-invalid");
    }
  }

  function updateSummaryPassengers() {
    const list = selectedBeneficiaries();
    const names = list.map((b) => b.label || "Elev").join(", ");
    if (!list.length) {
      els.previewPassengers.textContent = "Niciun pasager selectat";
      els.stagePassengersHint.textContent = "Selectează cel puțin un pasager";
      els.tripPassengersChip.textContent = "Pasageri";
    } else {
      els.previewPassengers.textContent = names;
      els.stagePassengersHint.textContent = list.length === 1 ? "Selectat: " + names : list.length + " pasageri: " + names;
      els.tripPassengersChip.textContent = list.length === 1 ? names : list.length + " pasageri";
    }
  }

  function updateDraftSummary() {
    const p = fieldPayload();
    els.previewTrainBadge.textContent = p.train || "Tren —";
    els.previewFrom.textContent = p.origin || "Plecare";
    els.previewTo.textContent = p.destination || "Sosire";
    els.previewDate.textContent = p.date || "—";
    const opOpt = els.operatorSelect.options[els.operatorSelect.selectedIndex];
    els.previewOperator.textContent = opOpt ? opOpt.textContent.replace(/\s*\(curând\)$/i, "") : "CFR Călători";
    els.previewRules.textContent = "Clasa a " + p.travel_class + "-a · Elev / Gratuitate";
    els.previewBox.classList.remove("bp-verified");
    els.previewStateTag.className = "bp-status";
    els.previewStateTag.textContent = "Ciornă";
    updateSummaryPassengers();
  }

  function updatePrepareButton() {
    const created = Boolean(state.lastCreatedKey && state.lastCreatedKey === currentOrderKey());
    const busy = state.previewBusy || state.submitting;
    els.nextToTripBtn.disabled = state.selected.size === 0;
    els.nextToConfirmBtn.disabled = busy;
    els.previewBtn.disabled = busy;
    els.quickApplyBtn.disabled = busy;
    els.prepareBtn.disabled = busy || state.selected.size === 0 || created;
    if (state.submitting) els.prepareBtn.textContent = "Se trimite...";
    else if (created) els.prepareBtn.textContent = "Comandă trimisă";
    else els.prepareBtn.textContent = "Pregătește biletul în Brave";
  }

  function invalidatePreview() {
    state.lastPreview = null;
    state.lastCreatedKey = null;
    clear(els.previewWarnings);
    els.previewWarnings.hidden = true;
    clearInvalidMarks();
    showMessage(els.tripMessage, "", "");
    showMessage(els.searchMessage, "", "");
    updateDraftSummary();
    updatePrepareButton();
  }

  function fillFieldsFromSearch(search) {
    if (!search) return;
    if (search.train && search.train.label) els.trainInput.value = search.train.label;
    if (search.route && search.route.from && search.route.from.name) els.originInput.value = search.route.from.name;
    if (search.route && search.route.to && search.route.to.name) els.destinationInput.value = search.route.to.name;
    if (search.date && search.date.display) {
      els.dateInput.value = search.date.display;
      syncPickerFromText();
    }
    if (search.operator) els.operatorSelect.value = search.operator;
    if (search.travel_class) els.classSelect.value = String(search.travel_class);
    if (search.discount) els.discountSelect.value = String(search.discount);
  }

  function renderVerifiedPreview(data) {
    const search = data.search || {};
    const offset = search.date && typeof search.date.day_offset === "number" ? search.date.day_offset : null;
    let dateText = search.date && search.date.display ? search.date.display : "—";
    if (offset === 0) dateText += " (azi)";
    else if (offset === 1) dateText += " (mâine)";
    else if (offset === 2) dateText += " (poimâine)";

    els.previewTrainBadge.textContent = search.train && search.train.label ? search.train.label : "—";
    els.previewFrom.textContent = search.route && search.route.from ? search.route.from.name : "—";
    els.previewTo.textContent = search.route && search.route.to ? search.route.to.name : "—";
    els.previewDate.textContent = dateText;
    els.previewOperator.textContent = search.operator_name || "CFR Călători";
    els.previewRules.textContent = "Clasa a " + (search.travel_class || 2) + "-a · Elev / Gratuitate";
    els.previewBox.classList.add("bp-verified");
    els.previewStateTag.className = "bp-status is-ok";
    els.previewStateTag.textContent = "Verificat";
    updateSummaryPassengers();

    clear(els.previewWarnings);
    const warnings = Array.isArray(search.warnings) ? search.warnings : [];
    for (const w of warnings) els.previewWarnings.appendChild(node("li", "", String(w)));
    els.previewWarnings.hidden = warnings.length === 0;
  }

  function markFieldInvalid(field, isQuick) {
    if (isQuick) {
      els.quickInput.setAttribute("aria-invalid", "true");
      els.quickInput.focus();
      return;
    }
    const target = FIELD_INPUTS[field];
    if (target) {
      target.setAttribute("aria-invalid", "true");
      target.focus();
    }
  }

  async function applyQuickCommand(advanceAfter) {
    const query = els.quickInput.value.trim();
    if (!query || state.previewBusy || state.submitting) return false;
    state.previewBusy = true;
    updatePrepareButton();
    clearInvalidMarks();
    showMessage(els.tripMessage, "", "");
    showMessage(els.searchMessage, "", "");
    try {
      const data = await api("/api/search/preview", { method: "POST", body: { query } });
      fillFieldsFromSearch(data.search);
      state.lastPreview = { key: payloadKey(fieldPayload()), data };
      renderVerifiedPreview(data);
      if (advanceAfter) goToView("confirm", "forward");
      else showToast("Date completate.");
      return true;
    } catch (err) {
      let text = err.message || "Nu am putut interpreta comanda rapidă.";
      if (Array.isArray(err.suggestions) && err.suggestions.length) text += " Variante: " + err.suggestions.join(", ") + ".";
      showMessage(els.tripMessage, text, "");
      if (state.view !== "trip") goToView("trip", "backward");
      markFieldInvalid(err.field, true);
      return false;
    } finally {
      state.previewBusy = false;
      updatePrepareButton();
    }
  }

  async function runPreview(advanceAfter) {
    if (state.previewBusy || state.submitting) return false;
    if (!hasIndividualFields() && els.quickInput.value.trim()) {
      return applyQuickCommand(advanceAfter);
    }
    state.previewBusy = true;
    updatePrepareButton();
    clearInvalidMarks();
    showMessage(els.tripMessage, "", "");
    showMessage(els.searchMessage, "", "");
    const targetMsg = state.view === "confirm" ? els.searchMessage : els.tripMessage;
    try {
      const data = await api("/api/search/preview", { method: "POST", body: fieldPayload() });
      fillFieldsFromSearch(data.search);
      state.lastPreview = { key: payloadKey(fieldPayload()), data };
      renderVerifiedPreview(data);
      if (advanceAfter) goToView("confirm", "forward");
      return true;
    } catch (err) {
      state.lastPreview = null;
      let text = err.message || "Nu am putut verifica ruta și trenul.";
      if (Array.isArray(err.suggestions) && err.suggestions.length) text += " Variante: " + err.suggestions.join(", ") + ".";
      showMessage(targetMsg, text, "");
      if (advanceAfter && state.view !== "trip") goToView("trip", "backward");
      markFieldInvalid(err.field, false);
      return false;
    } finally {
      state.previewBusy = false;
      updatePrepareButton();
    }
  }

  async function prepareJob() {
    if (state.previewBusy || state.submitting) return;
    const key = payloadKey(fieldPayload());
    if (!state.lastPreview || state.lastPreview.key !== key) {
      const ok = await runPreview(false);
      if (!ok) return;
    }
    const refs = selectedRefs();
    if (!refs.length) {
      showMessage(els.searchMessage, "Selectează cel puțin un pasager.", "");
      return;
    }
    const submittedKey = currentOrderKey();
    state.submitting = true;
    updatePrepareButton();
    showMessage(els.searchMessage, "", "");
    try {
      const res = await api("/api/jobs", {
        method: "POST",
        body: Object.assign({}, fieldPayload(), {
          beneficiaries: refs,
          auto_login: Boolean(els.autoLoginToggle.checked),
          capture_screenshot: Boolean(els.screenshotToggle.checked)
        })
      });
      state.lastCreatedKey = submittedKey;
      state.lastCreatedJobId = res && res.job ? res.job.id : null;
      showToast("Comandă trimisă către Brave.");
      postAppEvent("job-created");
      await refreshJobs();
    } catch (err) {
      showMessage(els.searchMessage, err.message || "Comanda nu a putut fi trimisă.", "");
    } finally {
      state.submitting = false;
      updatePrepareButton();
    }
  }

  // ------------------------------------------------------------------ pairing
  function renderPairing(data) {
    const code = typeof data.pairing_code === "string" ? data.pairing_code : "";
    const valid = /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(code);
    if (valid && els.pairingCode.textContent !== code) els.pairingCode.textContent = code;
    els.copyCodeBtn.disabled = !valid;

    const connected = Boolean(data.connected);
    const wasConnected = state.lastConnected;
    state.lastConnected = connected;

    if (connected) {
      els.connectionBadge.className = "capsule-pill connection-ok";
      els.connectionText.textContent = "Extensie OK";
      els.pairingSummary.className = "tag tag-green";
      els.pairingSummary.textContent = "Conectată";
      if (!wasConnected && state.openSheet === "pairing") {
        state.openSheet = null;
        state.pairingDismissed = false;
        syncSheetUI();
      }
    } else {
      els.connectionBadge.className = "capsule-pill connection-off";
      els.connectionText.textContent = "Conectează";
      els.pairingSummary.className = "tag";
      els.pairingSummary.textContent = "Neconectată";
      if (state.openSheet === null && !state.pairingDismissed && wasConnected) {
        state.openSheet = "pairing";
        syncSheetUI();
      }
    }
  }

  async function copyPairingCode() {
    const code = els.pairingCode.textContent.trim();
    if (!/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(code)) return;
    try {
      await navigator.clipboard.writeText(code);
      els.copyCodeBtn.textContent = "Copiat";
      setTimeout(() => {
        els.copyCodeBtn.textContent = "Copiază";
      }, 1500);
      showToast("Cod copiat.");
    } catch (_err) {
      showToast("Apasă Ctrl+C pentru a copia codul.");
    }
  }

  // ------------------------------------------------------------------ beneficiaries
  function updateBeneficiaryCount() {
    const total = state.beneficiaries.length;
    const chosen = state.selected.size;
    els.beneficiaryCount.textContent = chosen + " / " + total;
    updateSummaryPassengers();
  }

  function renderBeneficiaries() {
    clear(els.beneficiaryList);
    showMessage(els.beneficiariesMessage, state.beneficiariesError || "", "");
    const empty = state.beneficiaries.length === 0 && !state.beneficiariesError;
    els.beneficiariesEmpty.hidden = !empty;

    for (const item of state.beneficiaries) {
      const li = node("li", "beneficiary");
      const label = node("label", "beneficiary-check");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = state.selected.has(item.ref);
      checkbox.dataset.ref = item.ref;

      const main = node("span", "beneficiary-main");
      const titleLine = node("span", "beneficiary-title-line");
      titleLine.appendChild(node("span", "beneficiary-label", item.label || "Pasager"));
      if (item.is_default) titleLine.appendChild(node("span", "tag tag-default", "Implicit"));
      main.appendChild(titleLine);

      const fullName = [item.last_name || "", item.first_name || ""].filter(Boolean).join(" ");
      if (fullName) main.appendChild(node("span", "beneficiary-fullname", fullName));
      main.appendChild(
        node("span", "beneficiary-masks", "ID " + String(item.masked_id || "") + " · CNP " + String(item.masked_cnp || ""))
      );
      label.append(checkbox, main);

      const actions = node("div", "beneficiary-actions");
      const editBtn = node("button", "link-edit", "Editează");
      editBtn.type = "button";
      editBtn.dataset.editRef = item.ref;

      const delBtn = node("button", "link-danger", "Șterge");
      delBtn.type = "button";
      delBtn.dataset.removeRef = item.ref;

      actions.append(editBtn, delBtn);
      li.append(label, actions);
      els.beneficiaryList.appendChild(li);
    }
    updateBeneficiaryCount();
  }

  async function loadBeneficiaries() {
    state.lastCreatedKey = null;
    try {
      const data = await api("/api/beneficiaries");
      const list = Array.isArray(data.beneficiaries) ? data.beneficiaries : [];
      const currentRefs = new Set(list.map((item) => item.ref));

      for (const ref of Array.from(state.knownRefs)) {
        if (!currentRefs.has(ref)) {
          state.knownRefs.delete(ref);
          state.selected.delete(ref);
        }
      }
      const nextSelected = new Set();
      for (const item of list) {
        if (!state.knownRefs.has(item.ref)) {
          state.knownRefs.add(item.ref);
          if (item.is_default || list.length === 1) nextSelected.add(item.ref);
        } else if (state.selected.has(item.ref)) {
          nextSelected.add(item.ref);
        }
      }
      if (nextSelected.size === 0 && list.length > 0 && state.selected.size === 0) {
        const def = list.find((e) => e.is_default) || list[0];
        nextSelected.add(def.ref);
      }
      state.selected = nextSelected;
      state.beneficiaries = list;
      state.beneficiariesError = data.error || null;
      state.fileExists = Boolean(data.file_exists);
      renderBeneficiaries();
    } catch (err) {
      showMessage(els.beneficiariesMessage, err.message || "Nu am putut încărca pasagerii.", "");
    }
    updatePrepareButton();
  }

  function openEditBeneficiary(ref) {
    const item = state.beneficiaries.find((e) => e.ref === ref);
    if (!item) return;
    state.editingRef = ref;
    els.editLabel.value = item.label || "";
    els.editLastName.value = item.last_name || "";
    els.editFirstName.value = item.first_name || "";
    els.editId.value = "";
    els.editCnp.value = "";
    els.editDefault.checked = Boolean(item.is_default);
    showMessage(els.editBeneficiaryMessage, "", "");
    els.editBeneficiaryBox.hidden = false;
    els.editLabel.focus();
  }

  function closeEditBeneficiary() {
    state.editingRef = null;
    els.editBeneficiaryBox.hidden = true;
    els.editId.value = "";
    els.editCnp.value = "";
    showMessage(els.editBeneficiaryMessage, "", "");
  }

  async function saveEditBeneficiary() {
    if (state.savingEdit || !state.editingRef) return;
    const label = els.editLabel.value.trim();
    if (!label) {
      showMessage(els.editBeneficiaryMessage, "Eticheta este obligatorie.", "");
      return;
    }
    const payload = {
      label,
      last_name: els.editLastName.value.trim(),
      first_name: els.editFirstName.value.trim(),
      is_default: Boolean(els.editDefault.checked)
    };
    const newId = els.editId.value.trim();
    const newCnp = els.editCnp.value.trim();
    if (newId) payload.id = newId;
    if (newCnp) payload.cnp = newCnp;

    state.savingEdit = true;
    els.saveEditBtn.disabled = true;
    try {
      const oldRef = state.editingRef;
      const res = await api("/api/beneficiaries/" + encodeURIComponent(oldRef), { method: "PATCH", body: payload });
      const newRef = res.ref || oldRef;
      if (newRef !== oldRef && state.selected.has(oldRef)) {
        state.selected.delete(oldRef);
        state.knownRefs.delete(oldRef);
        state.selected.add(newRef);
        state.knownRefs.add(newRef);
      }
      closeEditBeneficiary();
      await loadBeneficiaries();
      await loadSecretsAndTools();
      showToast("Pasager actualizat.");
    } catch (err) {
      showMessage(els.editBeneficiaryMessage, err.message || "Eroare la salvare.", "");
    } finally {
      state.savingEdit = false;
      els.saveEditBtn.disabled = false;
    }
  }

  async function deleteBeneficiary(ref, button) {
    const item = state.beneficiaries.find((entry) => entry.ref === ref);
    if (!item) return;
    if (!window.confirm("Ștergi pe " + (item.label || "acest pasager") + " din cfr.txt?")) return;
    button.disabled = true;
    try {
      await api("/api/beneficiaries/" + encodeURIComponent(ref), { method: "DELETE" });
      if (state.editingRef === ref) closeEditBeneficiary();
      state.knownRefs.delete(ref);
      state.selected.delete(ref);
      state.lastCreatedKey = null;
      await loadBeneficiaries();
      await loadSecretsAndTools();
      showToast("Pasager șters.");
    } catch (err) {
      button.disabled = false;
      showMessage(els.beneficiariesMessage, err.message || "Nu am putut șterge pasagerul.", "");
    }
  }

  async function addBeneficiary() {
    if (state.adding) return;
    const payload = {
      label: els.addLabel.value.trim(),
      last_name: els.addLastName.value.trim(),
      first_name: els.addFirstName.value.trim(),
      id: els.addId.value.trim(),
      cnp: els.addCnp.value.trim(),
      is_default: Boolean(els.addDefault.checked)
    };
    if (!payload.label || !payload.id || !payload.cnp) {
      showMessage(els.addBeneficiaryMessage, "Completează eticheta, ID-ul și CNP-ul.", "");
      return;
    }
    state.adding = true;
    els.addBeneficiaryBtn.disabled = true;
    showMessage(els.addBeneficiaryMessage, "", "");
    try {
      const res = await api("/api/beneficiaries", { method: "POST", body: payload });
      const items = Array.isArray(res.beneficiaries) ? res.beneficiaries : [];
      const newest = items[items.length - 1];
      if (newest && newest.ref) {
        state.knownRefs.add(newest.ref);
        state.selected.add(newest.ref);
      }
      els.addLabel.value = "";
      els.addLastName.value = "";
      els.addFirstName.value = "";
      els.addId.value = "";
      els.addCnp.value = "";
      els.addDefault.checked = false;
      els.addPersonDetails.open = false;
      state.lastCreatedKey = null;
      await loadBeneficiaries();
      await loadSecretsAndTools();
      showToast("Pasager adăugat.");
    } catch (err) {
      showMessage(els.addBeneficiaryMessage, err.message || "Nu am putut salva pasagerul.", "");
    } finally {
      state.adding = false;
      els.addBeneficiaryBtn.disabled = false;
    }
  }

  // ------------------------------------------------------------------ secrets / tools sheet
  function renderSecretsStatus(sec) {
    state.secrets = sec;
    const cfrOk = Boolean(sec && sec.cfr && sec.cfr.valid);
    const loginOk = Boolean(sec && sec.login && sec.login.cfr_configured);

    if (cfrOk && loginOk) {
      els.secretsBadge.className = "capsule-pill pill-status-ok";
      els.secretsBadgeText.textContent = "Fișiere";
    } else if (cfrOk) {
      els.secretsBadge.className = "capsule-pill pill-status-warn";
      els.secretsBadgeText.textContent = "Fișiere";
    } else {
      els.secretsBadge.className = "capsule-pill pill-status-error";
      els.secretsBadgeText.textContent = "Fișiere!";
    }

    if (loginOk) {
      els.autoLoginToggle.disabled = false;
      els.autoLoginHint.textContent = sec.login.cfr_masked_email || "1 încercare";
    } else {
      els.autoLoginToggle.checked = false;
      els.autoLoginToggle.disabled = true;
      els.autoLoginHint.textContent = "Indisponibil";
    }

    clear(els.secretsGrid);
    const tiles = [
      { name: "cfr.txt", ok: cfrOk, detail: cfrOk ? sec.cfr.count + " pasageri" : (sec.cfr && sec.cfr.error) || "Lipsă" },
      { name: "login.txt", ok: loginOk, detail: loginOk ? sec.login.cfr_masked_email || "OK" : (sec.login && sec.login.error) || "Lipsă" },
      { name: "regio.txt", ok: Boolean(sec.regio && sec.regio.valid), detail: sec.regio && sec.regio.valid ? sec.regio.count + " (viitor)" : "Lipsă" },
      { name: "transferoviar.txt", ok: Boolean(sec.transferoviar && sec.transferoviar.valid), detail: sec.transferoviar && sec.transferoviar.valid ? sec.transferoviar.count + " (viitor)" : "Lipsă" }
    ];
    for (const t of tiles) {
      const card = node("div", "secret-tile " + (t.ok ? "secret-tile-ok" : "secret-tile-bad"));
      card.appendChild(node("strong", "", t.name));
      card.appendChild(node("span", "", t.detail));
      els.secretsGrid.appendChild(card);
    }
  }

  function renderAliases(aliases) {
    clear(els.aliasList);
    for (const a of aliases) {
      els.aliasList.appendChild(node("li", "alias-chip", a.alias + " → " + a.station_name));
    }
  }

  function renderRecentTrains(trains) {
    const sig = JSON.stringify(trains);
    if (sig === state.recentTrainsSig) return;
    state.recentTrainsSig = sig;
    clear(els.recentTrainsList);
    els.recentTrainsEmpty.hidden = trains.length > 0;
    for (const tr of trains) {
      const li = document.createElement("li");
      const btn = node("button", "recent-train-btn");
      btn.type = "button";
      btn.appendChild(node("span", "", (tr.label || tr.number) + " · " + tr.origin_name + " → " + tr.destination_name));
      const right = tr.departure_time && tr.arrival_time ? tr.departure_time + "–" + tr.arrival_time : tr.departure_time || "";
      if (right) btn.appendChild(node("span", "tag", right));
      btn.addEventListener("click", () => {
        els.trainInput.value = tr.label || tr.number;
        els.originInput.value = tr.origin_name;
        els.destinationInput.value = tr.destination_name;
        closeAllSheets();
        invalidatePreview();
        if (state.selected.size > 0) goToView("trip", "forward");
      });
      li.appendChild(btn);
      els.recentTrainsList.appendChild(li);
    }
  }

  async function loadSecretsAndTools() {
    const [secRes, statsRes, aliasRes, trainsRes] = await Promise.allSettled([
      api("/api/secrets/status"),
      api("/api/timetable/stats"),
      api("/api/timetable/aliases?source=user"),
      api("/api/timetable/trains?limit=8")
    ]);
    if (secRes.status === "fulfilled") renderSecretsStatus(secRes.value);
    if (statsRes.status === "fulfilled") {
      const st = statsRes.value;
      els.timetableStatsPill.textContent = st.stations + " stații · " + st.trains + " trenuri";
    }
    if (aliasRes.status === "fulfilled") renderAliases(Array.isArray(aliasRes.value.aliases) ? aliasRes.value.aliases : []);
    if (trainsRes.status === "fulfilled") renderRecentTrains(Array.isArray(trainsRes.value.trains) ? trainsRes.value.trains : []);
  }

  async function addAlias() {
    const alias = els.aliasInput.value.trim();
    const stationName = els.aliasStationInput.value.trim();
    if (!alias || !stationName) {
      showMessage(els.aliasMessage, "Completează prescurtarea și stația CFR.", "");
      return;
    }
    els.aliasAddBtn.disabled = true;
    showMessage(els.aliasMessage, "", "");
    try {
      await api("/api/timetable/aliases", { method: "POST", body: { alias, station_name: stationName } });
      els.aliasInput.value = "";
      els.aliasStationInput.value = "";
      await loadSecretsAndTools();
      showMessage(els.aliasMessage, "Alias salvat.", "success");
      showToast("Alias adăugat.");
    } catch (err) {
      showMessage(els.aliasMessage, err.message || "Nu am putut salva aliasul.", "");
    } finally {
      els.aliasAddBtn.disabled = false;
    }
  }

  // ------------------------------------------------------------------ jobs & live strip
  function formatTime(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    try {
      return new Intl.DateTimeFormat("ro-RO", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(date);
    } catch (_err) {
      return "";
    }
  }

  function makeMetaCell(label, value) {
    const div = document.createElement("div");
    div.appendChild(node("span", "meta-label", label));
    div.appendChild(node("strong", "", value));
    return div;
  }

  function updateJobsHeaderBadge(jobs) {
    els.jobsBadgeCount.textContent = String(jobs.length);
    const hasReady = jobs.some((j) => j.status === "ready_for_user");
    const hasActive = jobs.some((j) => ["queued", "claimed", "in_progress", "action_required"].includes(j.status));
    if (hasReady) {
      els.jobsBadge.className = "capsule-pill pill-jobs-ready";
      els.jobsBadgeText.textContent = "Gata";
    } else if (hasActive) {
      els.jobsBadge.className = "capsule-pill pill-jobs-active";
      els.jobsBadgeText.textContent = "Activ";
    } else {
      els.jobsBadge.className = "capsule-pill";
      els.jobsBadgeText.textContent = "Comenzi";
    }
  }

  function updateLiveOrderStrip(jobs) {
    if (!state.lastCreatedJobId) {
      els.liveOrderStrip.hidden = true;
      return;
    }
    const job = jobs.find((j) => j.id === state.lastCreatedJobId);
    if (!job) {
      els.liveOrderStrip.hidden = true;
      return;
    }
    els.liveOrderStrip.hidden = false;
    let stateClass = "live-strip";
    if (job.status === "ready_for_user") stateClass += " is-ready";
    else if (job.status === "completed") stateClass += " is-completed";
    else if (job.status === "action_required") stateClass += " is-action";
    else if (job.status === "failed") stateClass += " is-failed";
    els.liveOrderStrip.className = stateClass;

    els.liveOrderTitle.textContent =
      job.search && job.search.train ? job.search.train.label : "Comandă activă";
    els.liveOrderBadge.className = "badge badge-" + job.status;
    els.liveOrderBadge.textContent = STATUS_LABELS[job.status] || job.status;
    els.liveOrderMsg.textContent = job.message || "";
  }

  function buildJobCard(job) {
    const search = job.search || {};
    const train = search.train && search.train.label ? search.train.label : "Tren";
    const from = search.route && search.route.from ? search.route.from.name : "";
    const to = search.route && search.route.to ? search.route.to.name : "";
    const date = search.date && search.date.display ? search.date.display : "";
    const labels = Array.isArray(job.beneficiaries) ? job.beneficiaries : [];

    const li = node("li", "job job-" + job.status);
    const top = node("div", "job-top");
    const main = node("div", "job-main");
    main.appendChild(node("p", "job-title", train + (from && to ? " · " + from + " → " + to : "")));
    const metaParts = [];
    if (date) metaParts.push(date);
    if (labels.length) metaParts.push(labels.join(", "));
    if (metaParts.length) main.appendChild(node("p", "job-meta", metaParts.join(" · ")));
    top.append(main, node("span", "badge badge-" + job.status, STATUS_LABELS[job.status] || job.status));
    li.appendChild(top);

    if (job.message) li.appendChild(node("p", "job-message", job.message));

    if (job.summary && typeof job.summary === "object") {
      const s = job.summary;
      const grid = node("div", "summary-grid");
      grid.appendChild(makeMetaCell("Tren", s.train || train));
      grid.appendChild(makeMetaCell("Rută", s.route || from + " → " + to));
      grid.appendChild(makeMetaCell("Data", s.date || date));
      const timeStr = s.departure_time && s.arrival_time ? s.departure_time + " – " + s.arrival_time : s.departure_time || "—";
      grid.appendChild(makeMetaCell("Oră", timeStr));
      grid.appendChild(makeMetaCell("Clasă", s.travel_class || "Clasa a 2-a"));
      grid.appendChild(makeMetaCell("Reducere", s.discount || "Elev"));
      grid.appendChild(makeMetaCell("Pasageri", Array.isArray(s.passengers) ? s.passengers.join(", ") : labels.join(", ")));
      grid.appendChild(makeMetaCell("Preț", s.price || "0 Lei"));
      li.appendChild(grid);
    }

    if (job.confirmation && typeof job.confirmation === "object") {
      const c = job.confirmation;
      const banner = node("div", "confirmation-banner");
      banner.appendChild(node("strong", "", "Bilet emis / confirmat"));
      if (c.order_id) banner.appendChild(node("span", "", "Cod: " + c.order_id));
      if (c.screenshot_file) banner.appendChild(node("span", "tag tag-green", "Screenshot salvat"));
      li.appendChild(banner);
    }

    if (job.status === "action_required") {
      li.appendChild(node("p", "job-guidance", ACTION_GUIDANCE[job.action] || ACTION_GUIDANCE.manual));
    }
    if (job.status === "ready_for_user") {
      const steps = node("ol", "ready-steps");
      for (const step of READY_STEPS) steps.appendChild(node("li", "", step));
      li.appendChild(steps);
    }
    if (Array.isArray(job.history) && job.history.length > 1) {
      const details = node("details", "job-history");
      details.appendChild(node("summary", "", "Istoric (" + job.history.length + ")"));
      const ul = document.createElement("ul");
      for (const h of job.history.slice(-8)) {
        const at = formatTime(h.at);
        ul.appendChild(node("li", "", (at ? at + " — " : "") + (h.message || h.stage || h.status)));
      }
      details.appendChild(ul);
      li.appendChild(details);
    }

    const foot = node("div", "job-foot");
    const updated = formatTime(job.updated_at);
    foot.appendChild(node("span", "job-updated", updated ? "Actualizat " + updated : ""));
    const actions = node("div", "job-actions");
    if (job.status === "ready_for_user") {
      const complete = node("button", "btn-complete", "Am finalizat");
      complete.type = "button";
      complete.addEventListener("click", () => completeJob(job, complete));
      actions.appendChild(complete);
    }
    if (["queued", "claimed", "in_progress", "action_required", "ready_for_user"].includes(job.status)) {
      const cancel = node("button", "danger-btn", "Anulează");
      cancel.type = "button";
      cancel.addEventListener("click", () => cancelJob(job, cancel));
      actions.appendChild(cancel);
    }
    foot.appendChild(actions);
    li.appendChild(foot);
    return li;
  }

  function renderJobs(jobs) {
    updateJobsHeaderBadge(jobs);
    updateLiveOrderStrip(jobs);
    const signature = JSON.stringify(jobs);
    if (signature === state.jobsSig) return;
    state.jobsSig = signature;
    state.jobs = jobs;
    clear(els.jobsList);
    els.jobsEmpty.hidden = jobs.length > 0;
    els.jobsCount.textContent = String(jobs.length);
    for (const job of jobs) els.jobsList.appendChild(buildJobCard(job));
  }

  async function refreshJobs() {
    try {
      const data = await api("/api/jobs");
      renderJobs(Array.isArray(data.jobs) ? data.jobs : []);
      if (state.jobsLoadError) {
        state.jobsLoadError = false;
        showMessage(els.jobsMessage, "", "");
      }
    } catch (err) {
      state.jobsLoadError = true;
      showMessage(els.jobsMessage, err.message || "Comenzile nu au putut fi încărcate.", "");
    }
  }

  async function cancelJob(job, button) {
    if (!window.confirm("Anulezi această comandă? Nu se va emite nimic.")) return;
    button.disabled = true;
    try {
      await api("/api/jobs/" + encodeURIComponent(job.id) + "/cancel", { method: "POST" });
      postAppEvent("job-updated");
      await refreshJobs();
      showToast("Comandă anulată.");
    } catch (err) {
      button.disabled = false;
      showMessage(els.jobsMessage, err.message || "Nu am putut anula comanda.", "");
    }
  }

  async function completeJob(job, button) {
    if (!window.confirm("Ai primit deja confirmarea biletului în CFR?")) return;
    button.disabled = true;
    try {
      await api("/api/jobs/" + encodeURIComponent(job.id) + "/complete", { method: "POST" });
      postAppEvent("job-updated");
      await refreshJobs();
      showToast("Comandă finalizată.");
    } catch (err) {
      button.disabled = false;
      showMessage(els.jobsMessage, err.message || "Nu am putut marca comanda finalizată.", "");
    }
  }

  // ------------------------------------------------------------------ init & polling
  async function loadMeta() {
    try {
      const meta = await api("/api/meta");
      state.meta = meta;
      initDateChips(meta);
      initOperatorSelect(meta);
    } catch (_err) {}
  }

  async function tick() {
    const [pairingRes, jobsRes] = await Promise.allSettled([api("/api/bridge/pairing"), api("/api/jobs")]);
    if (pairingRes.status === "fulfilled") {
      renderPairing(pairingRes.value);
    } else {
      els.connectionBadge.className = "capsule-pill connection-error";
      els.connectionText.textContent = "Offline";
    }
    if (jobsRes.status === "fulfilled") {
      renderJobs(Array.isArray(jobsRes.value.jobs) ? jobsRes.value.jobs : []);
      if (state.jobsLoadError) {
        state.jobsLoadError = false;
        showMessage(els.jobsMessage, "", "");
      }
    } else {
      state.jobsLoadError = true;
    }
    state.pollTimer = setTimeout(tick, 1500);
  }

  function bindEvents() {
    // Header overlay sheets
    els.jobsBadge.addEventListener("click", () => openSheet("jobs"));
    els.secretsBadge.addEventListener("click", () => openSheet("tools"));
    els.connectionBadge.addEventListener("click", () => openSheet("pairing"));
    els.togglePairingBtn.addEventListener("click", closeAllSheets);
    els.closeToolsBtn.addEventListener("click", closeAllSheets);
    els.closeJobsBtn.addEventListener("click", closeAllSheets);
    els.sheetBackdrop.addEventListener("click", closeAllSheets);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && state.openSheet !== null) closeAllSheets();
    });
    els.copyCodeBtn.addEventListener("click", copyPairingCode);

    // Stage progress tabs
    els.navStepPassengers.addEventListener("click", () => goToView("passengers"));
    els.navStepTrip.addEventListener("click", () => goToView("trip"));
    els.navStepConfirm.addEventListener("click", async () => {
      if (state.selected.size === 0) {
        showMessage(els.beneficiariesMessage, "Selectează cel puțin un pasager pentru a continua.", "");
        return;
      }
      if (hasIndividualFields() || els.quickInput.value.trim()) {
        await runPreview(true);
      } else {
        goToView("confirm");
      }
    });

    // Stage navigation buttons
    els.nextToTripBtn.addEventListener("click", () => goToView("trip", "forward"));
    els.tripPassengersChip.addEventListener("click", () => goToView("passengers", "backward"));
    els.backToPassengersBtn.addEventListener("click", () => goToView("passengers", "backward"));
    els.backToTripBtn.addEventListener("click", () => goToView("trip", "backward"));

    // View B form submit (Continuă → View C)
    els.searchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      runPreview(true);
    });
    els.previewBtn.addEventListener("click", () => runPreview(false));
    els.prepareBtn.addEventListener("click", prepareJob);

    // Live strip actions
    els.openJobsFromStripBtn.addEventListener("click", () => openSheet("jobs"));
    els.newTicketBtn.addEventListener("click", () => {
      state.lastCreatedKey = null;
      state.lastCreatedJobId = null;
      els.liveOrderStrip.hidden = true;
      goToView("passengers", "backward");
    });

    // Quick command bar
    els.quickApplyBtn.addEventListener("click", () => applyQuickCommand(true));
    els.quickInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        applyQuickCommand(true);
      }
    });

    // Autocomplete & swap
    attachAutocomplete(els.originInput, els.originList);
    attachAutocomplete(els.destinationInput, els.destinationList);
    els.swapRouteBtn.addEventListener("click", () => {
      const tmp = els.originInput.value;
      els.originInput.value = els.destinationInput.value;
      els.destinationInput.value = tmp;
      invalidatePreview();
    });

    // Date & field sync
    els.dateInput.addEventListener("input", () => {
      syncPickerFromText();
      invalidatePreview();
    });
    els.datePicker.addEventListener("change", syncTextFromPicker);
    els.trainInput.addEventListener("input", invalidatePreview);
    els.operatorSelect.addEventListener("change", invalidatePreview);
    els.classSelect.addEventListener("change", invalidatePreview);
    els.discountSelect.addEventListener("change", invalidatePreview);
    els.autoLoginToggle.addEventListener("change", updatePrepareButton);
    els.screenshotToggle.addEventListener("change", updatePrepareButton);

    // Passengers CRUD & quick select
    els.selectDefaultBtn.addEventListener("click", () => {
      state.selected.clear();
      const def = state.beneficiaries.find((b) => b.is_default) || state.beneficiaries[0];
      if (def) state.selected.add(def.ref);
      state.lastCreatedKey = null;
      renderBeneficiaries();
      updatePrepareButton();
    });
    els.selectAllBtn.addEventListener("click", () => {
      state.selected = new Set(state.beneficiaries.map((b) => b.ref));
      state.lastCreatedKey = null;
      renderBeneficiaries();
      updatePrepareButton();
    });
    els.selectNoneBtn.addEventListener("click", () => {
      state.selected.clear();
      state.lastCreatedKey = null;
      renderBeneficiaries();
      updatePrepareButton();
    });

    els.beneficiaryList.addEventListener("change", (event) => {
      const checkbox = event.target.closest('input[type="checkbox"][data-ref]');
      if (!checkbox) return;
      const ref = checkbox.dataset.ref;
      if (checkbox.checked) state.selected.add(ref);
      else state.selected.delete(ref);
      state.lastCreatedKey = null;
      updateBeneficiaryCount();
      updatePrepareButton();
    });
    els.beneficiaryList.addEventListener("click", (event) => {
      const editBtn = event.target.closest("button[data-edit-ref]");
      if (editBtn) {
        openEditBeneficiary(editBtn.dataset.editRef);
        return;
      }
      const delBtn = event.target.closest("button[data-remove-ref]");
      if (delBtn) deleteBeneficiary(delBtn.dataset.removeRef, delBtn);
    });

    els.editBeneficiaryForm.addEventListener("submit", (event) => {
      event.preventDefault();
      saveEditBeneficiary();
    });
    els.cancelEditBtn.addEventListener("click", closeEditBeneficiary);
    els.cancelEditBtn2.addEventListener("click", closeEditBeneficiary);
    els.addBeneficiaryForm.addEventListener("submit", (event) => {
      event.preventDefault();
      addBeneficiary();
    });
    els.aliasForm.addEventListener("submit", (event) => {
      event.preventDefault();
      addAlias();
    });
  }

  function init() {
    bindEvents();
    updateProgressTabs();
    updateDraftSummary();
    updatePrepareButton();
    loadMeta();
    loadBeneficiaries();
    loadSecretsAndTools();
    tick();
  }

  init();
})();
