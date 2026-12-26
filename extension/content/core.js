/*
 * Shared runtime for the CFR content script: messaging, overlay, pauses,
 * status reporting, small DOM helpers. Loaded after pure.js and before steps.js/cfr.js.
 * All files live in the same content-script isolated world and share globalThis.CfrApp.
 */
(function () {
  "use strict";

  if (globalThis.CfrApp) return;
  const P = globalThis.CfrPure;
  if (!P) return;

  class CancelledError extends Error {}
  class StopError extends Error {
    constructor(message) {
      super(message);
      this.userMessage = message;
    }
  }
  class ReportError extends Error {}

  const state = {
    job: null,
    running: false,
    cancelled: false,
    closed: false,
    finished: false,
    paused: null,
    collapsed: false,
    autoLoginTried: false,
    scheduleTimes: null,
    overlayHost: null,
    overlayWrap: null,
    overlayKind: "",
    overlayTitle: "",
    overlayMessage: "",
    overlayOpts: {}
  };

  const A = (globalThis.CfrApp = {
    P,
    state,
    CancelledError,
    StopError,
    ReportError
  });

  // ------------------------------------------------------------------ messaging
  A.sendMessage = function sendMessage(msg, timeoutMs) {
    const limit = timeoutMs || 12000;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => finish({ ok: false, error: "timeout", retryable: true }), limit);
      try {
        chrome.runtime.sendMessage(msg, (resp) => {
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            finish({ ok: false, error: "network", retryable: true });
          } else {
            finish(resp || { ok: false, error: "network", retryable: true });
          }
        });
      } catch (_err) {
        finish({ ok: false, error: "network", retryable: true });
      }
    });
  };

  // ------------------------------------------------------------------ basic helpers
  A.sleep = function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  };

  A.checkCancelled = function checkCancelled() {
    if (state.cancelled || state.closed) throw new CancelledError();
  };

  A.isVisible = function isVisible(el) {
    if (!el || !(el instanceof Element)) return false;
    if (el.classList && el.classList.contains("not-displayed")) return false;
    let style;
    try {
      style = getComputedStyle(el);
    } catch (_err) {
      return false;
    }
    if (!style || style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };

  A.isDisabled = function isDisabled(el) {
    if (!el) return true;
    if (el.disabled === true) return true;
    if (el.getAttribute && (el.getAttribute("aria-disabled") === "true" || el.classList.contains("disabled"))) return true;
    return false;
  };

  A.clickEl = function clickEl(el) {
    try {
      el.scrollIntoView({ block: "center", inline: "nearest" });
    } catch (_err) {}
    el.click();
  };

  A.normText = function normText(value) {
    return String(value == null ? "" : value).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  };

  A.visibleStep = function visibleStep() {
    for (let n = 2; n <= 7; n++) {
      const el = document.getElementById("div-current-step-" + n);
      if (el && A.isVisible(el)) return n;
    }
    return null;
  };

  A.finalLabelText = function finalLabelText() {
    const span = document.getElementById("span-button-next-step-7");
    const btn = document.getElementById("button-next-step-7");
    const raw = (span && (span.innerText || span.textContent)) || (btn && (btn.innerText || btn.textContent)) || "";
    return A.normText(raw);
  };

  A.evaluateFinalLabelNow = function evaluateFinalLabelNow() {
    const label = A.finalLabelText();
    const ev = P.evaluateFinalLabel(label);
    return { ok: ev.ok, reason: ev.reason, label };
  };

  A.waitFor = async function waitFor(fn, options) {
    const opts = options || {};
    const timeout = opts.timeout == null ? 15000 : opts.timeout;
    const interval = opts.interval == null ? 200 : opts.interval;
    const started = Date.now();
    for (;;) {
      A.checkCancelled();
      let value = null;
      try {
        value = fn();
      } catch (_err) {
        value = null;
      }
      if (value) return value;
      if (Date.now() - started >= timeout) return null;
      await A.sleep(interval);
      A.checkCancelled();
    }
  };

  A.detectKnownError = function detectKnownError(text) {
    const folded = P.foldText(text || "");
    if (!folded) return null;
    if (/not\s*logged\s*in|notloggedin|nu\s+(mai\s+)?sunteti\s+autentificat/.test(folded)) {
      return "Se pare că nu mai ești autentificat în CFR. Autentifică-te în pagina CFR, apoi continuă.";
    }
    if (/temporarily\s+unavailable|temporar\s+indisponibil|indisponibil\s+temporar|service\s+temporar|maintenance\s+operations|mentenanta|intretinere/.test(folded)) {
      return "Serviciul CFR este temporar indisponibil. Așteaptă câteva momente și reîncearcă.";
    }
    if (/issue\s+with\s+your\s+request|wrongrequestdata|problema\s+cu\s+cererea|eroare\s+la\s+cerere/.test(folded)) {
      return "CFR a semnalat o problemă cu cererea. Reîncarcă pagina și reia de la început dacă este nevoie.";
    }
    if (/account\s+has\s+been\s+updated|contul\s+(dvs\.?\s+)?a\s+fost\s+actualizat/.test(folded)) {
      return "Contul CFR s-a schimbat de la ultima autentificare. Deloghează-te și autentifică-te din nou.";
    }
    if (/before\s+the\s+departure|plecarea\s+trenului\s+din/.test(folded)) {
      return "Timpul de cumpărare online pentru acest tren s-a încheiat (trenul pleacă prea curând).";
    }
    if (/time\s+reserved|timpul\s+rezervat|has\s+expired|a\s+expirat/.test(folded)) {
      return "Sesiunea de completare a datelor a expirat. Revino la pasul anterior sau reia comanda.";
    }
    if (/02:00\s*and\s*02:05|02:00\s*-\s*02:05|mentenanta\s+programata/.test(folded)) {
      return "CFR are mentenanță între 02:00 și 02:05. Reîncearcă după această oră.";
    }
    return null;
  };

  // ------------------------------------------------------------------ overlay (shadow DOM)
  const OVERLAY_CSS = `
    :host { all: initial; }
    .panel {
      width: 372px; max-width: calc(100vw - 32px); box-sizing: border-box;
      background: #ffffff; color: #17202a; border-radius: 12px;
      border: 1px solid #d7dde5; border-top: 5px solid #2563eb;
      box-shadow: 0 14px 38px rgba(15, 23, 42, 0.28);
      font: 14px/1.45 "Segoe UI", system-ui, -apple-system, Arial, sans-serif;
      overflow: hidden;
    }
    .panel.kind-action { border-top-color: #d97706; }
    .panel.kind-ready { border-top-color: #16a34a; }
    .panel.kind-error { border-top-color: #dc2626; }
    .panel.kind-cancel, .panel.kind-done { border-top-color: #64748b; }
    .head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; background: #f8fafc; border-bottom: 1px solid #e5e9f0; }
    .title { flex: 1; font-weight: 700; font-size: 14px; color: #0f172a; }
    .icon-btn { border: 0; background: transparent; color: #475569; font: inherit; font-size: 12px; cursor: pointer; padding: 3px 6px; border-radius: 6px; }
    .icon-btn:hover { background: #e2e8f0; color: #0f172a; }
    .body { padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .msg { white-space: pre-line; overflow-wrap: anywhere; color: #1f2937; }
    .spinner { width: 18px; height: 18px; border-radius: 50%; border: 3px solid #bfdbfe; border-top-color: #2563eb; animation: spin 0.9s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 2px; }
    button.action {
      border: 1px solid transparent; border-radius: 8px; padding: 8px 12px; font: inherit; font-weight: 600;
      cursor: pointer; line-height: 1.2;
    }
    button.primary { background: #2563eb; color: #fff; }
    button.primary:hover { background: #1d4ed8; }
    button.secondary { background: #fff; color: #334155; border-color: #cbd5e1; }
    button.secondary:hover { background: #f1f5f9; }
    button.danger { background: #fff; color: #b91c1c; border-color: #fecaca; }
    button.danger:hover { background: #fef2f2; }
    .panel.collapsed .body { display: none; }
    .panel.collapsed .head { border-bottom: 0; }
  `;

  function ensureOverlay() {
    if (state.overlayWrap && document.documentElement.contains(state.overlayHost)) return state.overlayWrap;
    const host = document.createElement("div");
    host.id = "cfr-free-assistant-overlay-host";
    host.style.cssText = "position:fixed;top:14px;right:14px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = OVERLAY_CSS;
    root.appendChild(style);
    const wrap = document.createElement("div");
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-live", "polite");
    root.appendChild(wrap);
    document.documentElement.appendChild(host);
    state.overlayHost = host;
    state.overlayWrap = wrap;
    return wrap;
  }

  A.hideOverlay = function hideOverlay() {
    if (state.overlayHost && state.overlayHost.parentNode) state.overlayHost.parentNode.removeChild(state.overlayHost);
    state.overlayHost = null;
    state.overlayWrap = null;
  };

  function makeButton(label, className, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "action " + className;
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  A.renderOverlay = function renderOverlay(kind, title, message, opts) {
    const options = opts || {};
    state.overlayKind = kind;
    state.overlayTitle = title;
    state.overlayMessage = message;
    state.overlayOpts = options;
    const wrap = ensureOverlay();
    wrap.textContent = "";
    wrap.className = "panel kind-" + kind + (state.collapsed ? " collapsed" : "");

    const head = document.createElement("div");
    head.className = "head";
    const titleEl = document.createElement("div");
    titleEl.className = "title";
    titleEl.textContent = title;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "icon-btn";
    toggle.textContent = state.collapsed ? "Arată" : "Ascunde";
    toggle.setAttribute("aria-label", state.collapsed ? "Arată panoul" : "Minimizează panoul");
    toggle.addEventListener("click", () => {
      state.collapsed = !state.collapsed;
      A.renderOverlay(state.overlayKind, state.overlayTitle, state.overlayMessage, state.overlayOpts);
    });
    head.append(titleEl, toggle);
    wrap.appendChild(head);

    if (state.collapsed) return;

    const body = document.createElement("div");
    body.className = "body";
    if (kind === "working") {
      const spin = document.createElement("div");
      spin.className = "spinner";
      spin.setAttribute("aria-hidden", "true");
      body.appendChild(spin);
    }
    const msg = document.createElement("div");
    msg.className = "msg";
    msg.textContent = message;
    body.appendChild(msg);

    const actions = document.createElement("div");
    actions.className = "actions";
    if (options.primaryLabel && typeof options.onPrimary === "function") {
      actions.appendChild(makeButton(options.primaryLabel, "primary", () => options.onPrimary()));
    }
    const defaultCancel = (kind === "working" || kind === "action") && !state.cancelled && !state.closed;
    const showCancel = options.showCancel === undefined ? defaultCancel : Boolean(options.showCancel) && !state.cancelled && !state.closed;
    if (showCancel) {
      actions.appendChild(makeButton("Anulează comanda", "danger", () => A.cancelFromOverlay()));
    }
    if (options.hideLabel) {
      actions.appendChild(makeButton(options.hideLabel, "secondary", () => A.hideOverlay()));
    }
    if (actions.childNodes.length) body.appendChild(actions);
    wrap.appendChild(body);
  };

  A.showWorking = function showWorking(message) {
    const title = state.job && state.job.train ? "Se pregătește " + state.job.train.label : "Se pregătește comanda";
    A.renderOverlay("working", title, message, {});
  };

  // ------------------------------------------------------------------ highlighting the final button (never clicking it)
  function highlightFinalButton() {
    const btn = document.getElementById("button-next-step-7");
    if (!btn) return;
    try {
      btn.style.setProperty("outline", "4px solid #16a34a", "important");
      btn.style.setProperty("outline-offset", "3px", "important");
      btn.style.setProperty("box-shadow", "0 0 0 8px rgba(22, 163, 74, 0.25)", "important");
    } catch (_err) {}
  }
  function removeHighlight() {
    const btn = document.getElementById("button-next-step-7");
    if (!btn) return;
    try {
      btn.style.removeProperty("outline");
      btn.style.removeProperty("outline-offset");
      btn.style.removeProperty("box-shadow");
    } catch (_err) {}
  }
  A.highlightFinalButton = highlightFinalButton;
  A.removeHighlight = removeHighlight;

  // ------------------------------------------------------------------ user pauses
  function waitForUser(action, message, opts) {
    const options = opts || {};
    return new Promise((resolve, reject) => {
      let done = false;
      let pollId = null;
      const token = {};
      const cleanup = () => {
        if (pollId) clearInterval(pollId);
        if (state.paused && state.paused.id === token) state.paused = null;
      };
      const finish = (how) => {
        if (done) return;
        done = true;
        cleanup();
        resolve(how);
      };
      const fail = (err) => {
        if (done) return;
        done = true;
        cleanup();
        reject(err);
      };
      state.paused = { id: token, cancel: () => fail(new CancelledError()) };
      const titles = {
        captcha: "Rezolvă verificarea de securitate CFR",
        login: "Autentifică-te în CFR",
        manual: "Este nevoie de tine în pagina CFR"
      };
      A.renderOverlay("action", options.title || titles[action] || titles.manual, message, {
        primaryLabel: options.continueLabel || "Am rezolvat — continuă",
        onPrimary: () => finish("continue"),
        showCancel: true
      });
      if (typeof options.autoResume === "function") {
        pollId = setInterval(() => {
          if (done) return;
          if (state.cancelled || state.closed) {
            fail(new CancelledError());
            return;
          }
          let ready = false;
          try {
            ready = Boolean(options.autoResume());
          } catch (_err) {
            ready = false;
          }
          if (ready) finish("auto");
        }, 450);
      }
    });
  }

  A.pauseForUser = async function pauseForUser(action, stage, reportMessage, overlayText, opts) {
    if (overlayText && typeof overlayText === "object") {
      opts = overlayText;
      overlayText = reportMessage;
    }
    await A.report("action_required", stage, reportMessage, action);
    await waitForUser(action, overlayText || reportMessage, opts);
  };

  A.cancelFromOverlay = async function cancelFromOverlay() {
    if (state.cancelled || state.closed) return;
    state.cancelled = true;
    state.finished = true;
    removeHighlight();
    const paused = state.paused;
    state.paused = null;
    A.renderOverlay(
      "cancel",
      "Comandă anulată",
      "Comanda a fost anulată înainte de trimitere. Nu s-a emis niciun bilet și nu s-a trimis nimic către CFR.",
      { hideLabel: "Ascunde panoul", showCancel: false }
    );
    if (paused) {
      try {
        paused.cancel();
      } catch (_err) {}
    }
    if (state.job) {
      try {
        await A.sendMessage({
          type: "job-status",
          jobId: state.job.job_id,
          state: "cancelled",
          stage: "cancelled",
          message: "Comandă anulată din pagina CFR.",
          action: null
        });
      } catch (_err) {}
    }
  };

  A.handleClosedFromBackground = function handleClosedFromBackground(msg) {
    if (!state.job || !msg || msg.jobId !== state.job.job_id) return;
    state.cancelled = true;
    state.closed = true;
    state.finished = true;
    removeHighlight();
    const paused = state.paused;
    state.paused = null;
    if (msg.reason === "completed") {
      A.renderOverlay("done", "Comandă finalizată", "Comanda a fost marcată ca finalizată în aplicația locală. Poți închide acest panou.", {
        hideLabel: "Ascunde panoul",
        showCancel: false
      });
    } else if (msg.reason === "failed") {
      A.renderOverlay("error", "Comanda s-a oprit", msg.message || "Comanda nu a putut fi finalizată.", {
        hideLabel: "Ascunde panoul",
        showCancel: false
      });
    } else {
      A.renderOverlay("cancel", "Comandă anulată", msg.message || "Comanda a fost anulată din aplicația locală.", {
        hideLabel: "Ascunde panoul",
        showCancel: false
      });
    }
    if (paused) {
      try {
        paused.cancel();
      } catch (_err) {}
    }
  };

  // ------------------------------------------------------------------ status reporting
  A.requestCfrLogin = async function requestCfrLogin() {
    if (state.cancelled || state.closed || !state.job) return { ok: false, error: "closed" };
    return A.sendMessage({ type: "cfr-login", jobId: state.job.job_id }, 15000);
  };

  A.notifyFinalClicked = function notifyFinalClicked() {
    if (!state.job) return;
    try {
      chrome.runtime.sendMessage({ type: "final-button-clicked", jobId: state.job.job_id }, () => {
        void chrome.runtime.lastError;
      });
    } catch (_err) {}
  };

  A.report = async function report(stateName, stage, message, action, extra) {
    if (state.cancelled || state.closed) throw new CancelledError();
    if (!state.job) throw new ReportError("Comanda nu este cunoscută în extensie.");
    const extras = extra && typeof extra === "object" ? extra : {};
    let last = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (state.cancelled || state.closed) throw new CancelledError();
      const msgPayload = {
        type: "job-status",
        jobId: state.job.job_id,
        state: stateName,
        stage: stage,
        message: message,
        action: action || null
      };
      if (extras.summary !== undefined) msgPayload.summary = extras.summary;
      if (extras.confirmation !== undefined) msgPayload.confirmation = extras.confirmation;
      const resp = await A.sendMessage(msgPayload);
      if (resp && resp.cancel_requested) {
        state.cancelled = true;
        state.closed = true;
        state.finished = true;
        removeHighlight();
        const paused = state.paused;
        state.paused = null;
        A.renderOverlay("cancel", "Comandă anulată", "Comanda a fost anulată în aplicația locală.", {
          hideLabel: "Ascunde panoul",
          showCancel: false
        });
        if (paused) {
          try {
            paused.cancel();
          } catch (_err) {}
        }
        throw new CancelledError();
      }
      if (resp && resp.ok) return resp;
      last = resp;
      const retryable = !resp || resp.retryable === true || resp.error === "network" || resp.error === "timeout";
      if (!retryable) break;
      await A.sleep(500);
    }
    state.cancelled = true;
    state.closed = true;
    state.finished = true;
    removeHighlight();
    let userMessage = "Nu mai pot contacta aplicația locală. Extensia s-a oprit fără a trimite comanda.";
    if (last && last.error === "unauthorized") {
      userMessage = "Extensia nu mai este conectată la aplicația locală. Reconnecteaz-o din popup cu codul afișat în aplicație.";
    } else if (last && last.status === 404) {
      userMessage = "Comanda nu mai există în aplicația locală (serverul local a fost repornit?). Extensia s-a oprit.";
    } else if (last && last.message) {
      userMessage = "Aplicația locală a respins actualizarea comenzii: " + last.message + " Extensia s-a oprit.";
    }
    throw new ReportError(userMessage);
  };

  A.showLocalFailure = function showLocalFailure(message) {
    state.cancelled = true;
    state.closed = true;
    state.finished = true;
    removeHighlight();
    const paused = state.paused;
    state.paused = null;
    A.renderOverlay("error", "Comanda s-a oprit", message, { hideLabel: "Ascunde panoul", showCancel: false });
    if (paused) {
      try {
        paused.cancel();
      } catch (_err) {}
    }
  };

  A.failJob = async function failJob(message) {
    if (state.cancelled || state.closed) return;
    state.finished = true;
    removeHighlight();
    A.renderOverlay("error", "Comanda s-a oprit", message, { hideLabel: "Ascunde panoul", showCancel: false });
    try {
      await A.report("failed", "failed", message, null);
    } catch (_err) {
      // If reporting failed, report() already rendered/switched to the appropriate terminal overlay.
    }
  };

  // Background can close the active job at any time (user cancelled/completed, tab closed, ...).
  try {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg && msg.type === "job-closed") {
        A.handleClosedFromBackground(msg);
        if (typeof sendResponse === "function") sendResponse({ ok: true });
      }
    });
  } catch (_err) {}
})();
