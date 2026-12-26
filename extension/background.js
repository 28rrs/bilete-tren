/*
 * MV3 service worker for the CFR free-ticket assistant.
 *
 * Responsibilities:
 *  - pair once with the local app (pairing code -> persistent bridge token);
 *  - poll the local bridge while a local UI tab is open (plus a 30 s alarm);
 *  - claim one job at a time, open/focus the CFR tab in the user's Brave profile;
 *  - relay status between the CFR content script and the local backend;
 *  - when a job is READY, keep only a locked reference ({jobId, state, tabId}) and
 *    drop all passenger IDs/CNPs from extension storage and memory.
 *
 * This worker never logs tokens, IDs, CNPs or job payloads.
 */
"use strict";

const API_BASE = "http://127.0.0.1:8000";
const CFR_ORIGIN = "https://bilete.cfrcalatori.ro";
const CFR_TAB_PATTERN = CFR_ORIGIN + "/*";
const LOCAL_ORIGINS = ["http://127.0.0.1:8000/", "http://localhost:8000/"];
const POLL_ALARM = "cfr-free-poll";
const KEY_TOKEN = "bridgeToken";
const KEY_ACTIVE = "activeJob";
const VERSION = chrome.runtime.getManifest().version;

let pollPromise = null;
let connection = { connected: false, error: null, checkedAt: 0 };

// ------------------------------------------------------------------ helpers
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function emptyResult(status, error) {
  return { ok: false, status: status || 0, data: null, error: error || "network" };
}

async function api(path, options) {
  const opts = options || {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 7000);
  try {
    const headers = { Accept: "application/json" };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (opts.auth !== false) {
      if (!opts.token) return emptyResult(0, "unpaired");
      headers.Authorization = "Bearer " + opts.token;
    }
    const response = await fetch(API_BASE + path, {
      method: opts.method || "GET",
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      cache: "no-store",
      signal: controller.signal
    });
    let data = null;
    try {
      data = await response.json();
    } catch (_err) {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  } catch (_err) {
    return emptyResult(0, "network");
  } finally {
    clearTimeout(timer);
  }
}

function serverMessage(result, fallback) {
  const err = result && result.data && result.data.error;
  if (err && typeof err.message === "string" && err.message) return err.message.slice(0, 260);
  return fallback;
}

async function readState() {
  return chrome.storage.local.get([KEY_TOKEN, KEY_ACTIVE]);
}

function activeId(activeJob) {
  if (!activeJob) return null;
  return activeJob.state === "ready_for_user" ? activeJob.jobId || null : activeJob.job_id || null;
}

async function clearActiveIf(predicate) {
  const state = await chrome.storage.local.get(KEY_ACTIVE);
  const current = state.activeJob;
  if (!current || !predicate(current)) return null;
  await chrome.storage.local.remove(KEY_ACTIVE);
  return current;
}

async function clearLock(lock) {
  return clearActiveIf(
    (aj) => aj.state === "ready_for_user" && aj.jobId === lock.jobId && aj.tabId === lock.tabId
  );
}

async function lockActive(jobId, fallbackTabId) {
  const state = await chrome.storage.local.get(KEY_ACTIVE);
  const current = state.activeJob;
  if (!current || current.job_id !== jobId) return false;
  const tabId = typeof current.tabId === "number" ? current.tabId : typeof fallbackTabId === "number" ? fallbackTabId : null;
  // Deliberately keep only the lock: all passenger secrets leave storage here.
  await chrome.storage.local.set({
    activeJob: {
      jobId,
      state: "ready_for_user",
      tabId,
      captureScreenshot: Boolean(current.captureScreenshot),
      awaitingConfirmation: false
    }
  });
  return true;
}

// ------------------------------------------------------------------ tab notifications
async function sendToTab(tabId, message) {
  if (typeof tabId !== "number") return false;
  try {
    await chrome.tabs.sendMessage(tabId, message);
    return true;
  } catch (_err) {
    return false;
  }
}

async function notifyClosed(tabId, jobId, status, customMessage) {
  const base = { type: "job-closed", jobId };
  if (status === "completed") {
    return sendToTab(tabId, Object.assign(base, { reason: "completed" }));
  }
  if (status === "failed") {
    return sendToTab(
      tabId,
      Object.assign(base, {
        reason: "failed",
        message: customMessage || "Comanda nu a putut fi finalizată în pagina CFR."
      })
    );
  }
  return sendToTab(
    tabId,
    Object.assign(base, {
      reason: "cancelled",
      message: customMessage || "Comanda a fost anulată în aplicația locală."
    })
  );
}

// ------------------------------------------------------------------ auth / connection
async function handleUnauthorized(failedToken) {
  const state = await readState();
  if (!state.bridgeToken || (failedToken && state.bridgeToken !== failedToken)) {
    // Token was already replaced/removed by a newer pairing action.
    return { ok: false, error: "unauthorized" };
  }
  await chrome.storage.local.remove(KEY_TOKEN);
  if (state.activeJob) {
    const id = activeId(state.activeJob);
    await clearActiveIf((aj) => activeId(aj) === id);
    await notifyClosed(
      state.activeJob.tabId,
      id,
      "cancelled",
      "Extensia nu mai este conectată la aplicația locală. Reconnecteaz-o din popup cu codul afișat în aplicație."
    );
  }
  connection = { connected: false, error: "unauthorized", checkedAt: Date.now() };
  return { ok: false, error: "unauthorized" };
}

async function heartbeat(token) {
  const result = await api("/api/bridge/heartbeat", {
    method: "POST",
    token,
    body: { version: VERSION }
  });
  if (result.ok) {
    connection = { connected: true, error: null, checkedAt: Date.now() };
    return { ok: true };
  }
  if (result.status === 401) return handleUnauthorized(token);
  const err = result.status === 0 ? "offline" : "error";
  connection = { connected: false, error: err, checkedAt: Date.now() };
  return { ok: false, error: err, status: result.status };
}

// ------------------------------------------------------------------ backend state
async function getBackendJob(token, jobId) {
  const result = await api("/api/bridge/jobs/" + encodeURIComponent(jobId), { token });
  if (result.status === 401) return { kind: "unauthorized" };
  if (result.status === 404) return { kind: "not_found" };
  if (!result.ok || !result.data || !result.data.job) {
    return { kind: "error", status: result.status };
  }
  return { kind: "ok", status: result.data.job.status, job: result.data.job };
}

/**
 * Cancel a READY lock. Returns:
 *   "cleared" | "transient" | "unauthorized"
 * Notifications are sent only when the backend reveals the job was already
 * completed/failed before our cancel arrived.
 */
async function cancelLock(lock, token, message) {
  const result = await api("/api/bridge/jobs/" + encodeURIComponent(lock.jobId) + "/status", {
    method: "POST",
    token,
    body: {
      state: "cancelled",
      stage: "cancelled",
      message: message || "Comandă anulată înainte de trimitere.",
      action: null
    }
  });
  if (result.status === 401) return "unauthorized";
  if (result.status === 404) {
    await clearLock(lock);
    return "cleared";
  }
  if (result.ok) {
    // Either accepted (ready -> cancelled) or already cancelled (cancel_requested).
    await clearLock(lock);
    return "cleared";
  }
  if (result.status === 409) {
    const got = await getBackendJob(token, lock.jobId);
    if (got.kind === "ok") {
      await clearLock(lock);
      await notifyClosed(lock.tabId, lock.jobId, got.status, null);
      return "cleared";
    }
    if (got.kind === "not_found") {
      await clearLock(lock);
      return "cleared";
    }
    if (got.kind === "unauthorized") return "unauthorized";
    return "transient";
  }
  return "transient";
}

async function persistCancelMessage(lock, message) {
  const state = await chrome.storage.local.get(KEY_ACTIVE);
  const current = state.activeJob;
  if (!current || current.state !== "ready_for_user" || current.jobId !== lock.jobId || current.tabId !== lock.tabId) {
    return;
  }
  await chrome.storage.local.set({
    activeJob: Object.assign({}, current, { cancelMessage: message })
  });
}

/** Called when the READY tab is closed, reloaded/navigated, or reloads its content script. */
async function closeReadyLock(tabId, message) {
  const state = await readState();
  const active = state.activeJob;
  if (!active || active.state !== "ready_for_user" || active.tabId !== tabId) return;
  const token = state.bridgeToken;
  if (!token) {
    await clearLock(active);
    return;
  }
  const result = await cancelLock(active, token, message);
  if (result === "transient") {
    await persistCancelMessage(active, message);
  } else if (result === "unauthorized") {
    await handleUnauthorized(token);
  }
}

// ------------------------------------------------------------------ reconcile active job
async function reconcileActive(activeJob, token) {
  if (activeJob.state === "ready_for_user") {
    if (activeJob.cancelMessage) {
      // The tab already left READY while the backend was unreachable: retry the cancel.
      await closeReadyLock(activeJob.tabId, activeJob.cancelMessage);
      return;
    }
    const got = await getBackendJob(token, activeJob.jobId);
    if (got.kind === "unauthorized") {
      await handleUnauthorized(token);
      return;
    }
    if (got.kind === "not_found") {
      await clearLock(activeJob);
      await notifyClosed(
        activeJob.tabId,
        activeJob.jobId,
        "cancelled",
        "Comanda nu mai există în aplicația locală (serverul local a fost repornit?)."
      );
      return;
    }
    if (got.kind === "error") return;
    if (got.status === "ready_for_user") return;
    await clearLock(activeJob);
    await notifyClosed(activeJob.tabId, activeJob.jobId, got.status, null);
    return;
  }

  // Full active job (still before READY, so secrets are still needed).
  const id = activeJob.job_id;
  if (!id) {
    await clearActiveIf((aj) => !aj.job_id && aj.state !== "ready_for_user");
    return;
  }

  if (activeJob.openFailed) {
    const r = await api("/api/bridge/jobs/" + encodeURIComponent(id) + "/status", {
      method: "POST",
      token,
      body: {
        state: "failed",
        stage: "failed",
        message: "Nu am putut deschide tabul CFR în Brave. Verifică extensia și reia comanda.",
        action: null
      }
    });
    if (r.status === 401) {
      await handleUnauthorized(token);
    } else if (r.ok || r.status === 404 || r.status === 409) {
      await clearActiveIf((aj) => aj.job_id === id);
    }
    return;
  }

  const got = await getBackendJob(token, id);
  if (got.kind === "unauthorized") {
    await handleUnauthorized(token);
    return;
  }
  if (got.kind === "not_found") {
    await clearActiveIf((aj) => aj.job_id === id);
    await notifyClosed(
      activeJob.tabId,
      id,
      "cancelled",
      "Comanda nu mai există în aplicația locală (serverul local a fost repornit?)."
    );
    return;
  }
  if (got.kind === "error") return;

  if (got.status === "ready_for_user") {
    // The backend reached READY but the worker died before storing the lock.
    await lockActive(id, activeJob.tabId);
    return;
  }
  if (got.status === "cancelled" || got.status === "completed" || got.status === "failed") {
    await clearActiveIf((aj) => aj.job_id === id);
    await notifyClosed(activeJob.tabId, id, got.status, null);
  }
  // queued / claimed / in_progress / action_required: keep the active job.
}

// ------------------------------------------------------------------ CFR tab
async function focusWindow(windowId) {
  if (typeof windowId !== "number") return;
  try {
    await chrome.windows.update(windowId, { focused: true });
  } catch (_err) {
    // Window may have been closed meanwhile.
  }
}

/** Bind tabId to the full active job only if it still exists and has no tab yet. */
async function bindTab(jobId, tabId, onlyIfUnbound) {
  const state = await chrome.storage.local.get(KEY_ACTIVE);
  const current = state.activeJob;
  if (!current || current.state === "ready_for_user" || current.openFailed) return null;
  if (current.job_id !== jobId) return null;
  if (onlyIfUnbound && current.tabId != null) return null;
  const updated = Object.assign({}, current, { tabId });
  await chrome.storage.local.set({ activeJob: updated });
  return updated;
}

async function openCfrForJob(record) {
  const jobId = record.job_id;
  const url = record.search_url;
  if (!jobId || !url) throw new Error("bad_job");

  const tabs = await chrome.tabs.query({ url: CFR_TAB_PATTERN });
  const existing =
    tabs.find((t) => typeof t.id === "number" && !t.discarded) ||
    tabs.find((t) => typeof t.id === "number") ||
    null;

  if (existing) {
    const bound = await bindTab(jobId, existing.id, false);
    if (!bound) return;
    await chrome.tabs.update(existing.id, { url, active: true });
    await focusWindow(existing.windowId);
    return;
  }

  const created = await chrome.tabs.create({ url: "about:blank", active: false });
  if (!created || typeof created.id !== "number") throw new Error("no_tab");
  const bound = await bindTab(jobId, created.id, false);
  if (!bound) {
    try {
      await chrome.tabs.remove(created.id);
    } catch (_err) {}
    return;
  }
  await focusWindow(created.windowId);
  await chrome.tabs.update(created.id, { url, active: true });
}

async function reportOpenFailure(record, token) {
  const state = await chrome.storage.local.get(KEY_ACTIVE);
  const current = state.activeJob;
  if (current && current.job_id === record.job_id) {
    await chrome.storage.local.set({
      activeJob: Object.assign({}, current, { openFailed: true })
    });
  }
  const r = await api("/api/bridge/jobs/" + encodeURIComponent(record.job_id) + "/status", {
    method: "POST",
    token,
    body: {
      state: "failed",
      stage: "failed",
      message: "Nu am putut deschide tabul CFR în Brave. Verifică extensia și reia comanda.",
      action: null
    }
  });
  if (r.status === 401) {
    await handleUnauthorized(token);
  } else if (r.ok || r.status === 404 || r.status === 409) {
    await clearActiveIf((aj) => aj.job_id === record.job_id);
  }
}

// ------------------------------------------------------------------ poll / claim loop
async function doPoll() {
  let state = await readState();
  if (!state.bridgeToken) return { ok: false, error: "unpaired" };
  const token = state.bridgeToken;

  const hb = await heartbeat(token);
  if (!hb.ok) return hb;

  state = await readState();
  if (!state.activeJob) {
    // Nothing to reconcile.
  } else {
    await reconcileActive(state.activeJob, state.bridgeToken || token);
  }

  state = await readState();
  if (state.activeJob) {
    const active = state.activeJob;
    // Recover a claimed job whose tab was never opened (worker restart mid-open).
    if (
      active.state !== "ready_for_user" &&
      active.job_id &&
      active.tabId == null &&
      !active.openFailed &&
      state.bridgeToken
    ) {
      try {
        await openCfrForJob(active);
      } catch (_err) {
        await reportOpenFailure(active, state.bridgeToken);
      }
    }
    return { ok: true };
  }
  if (!state.bridgeToken) return { ok: false, error: "unpaired" };
  const currentToken = state.bridgeToken;

  const claim = await api("/api/bridge/jobs/claim", { method: "POST", token: currentToken });
  if (claim.status === 401) return handleUnauthorized(currentToken);
  if (!claim.ok) {
    if (claim.status === 0) connection = { connected: false, error: "offline", checkedAt: Date.now() };
    return { ok: false, error: claim.status === 0 ? "offline" : "error", status: claim.status };
  }
  const job = claim.data && claim.data.job;
  if (!job || !job.job_id) return { ok: true, claimed: false };

  // Single-flight poll means no other claim can race us; re-check storage anyway.
  state = await readState();
  if (state.activeJob || state.bridgeToken !== currentToken) {
    await api("/api/bridge/jobs/" + encodeURIComponent(job.job_id) + "/status", {
      method: "POST",
      token: currentToken,
      body: {
        state: "failed",
        stage: "failed",
        message: "Extensia nu a putut prelua comanda. Reia comanda din aplicația locală.",
        action: null
      }
    });
    return { ok: false, error: "busy" };
  }

  const record = Object.assign({}, job, { tabId: null });
  await chrome.storage.local.set({ activeJob: record });
  try {
    await openCfrForJob(record);
  } catch (_err) {
    await reportOpenFailure(record, currentToken);
  }
  return { ok: true, claimed: true };
}

function pollNow() {
  if (pollPromise) return pollPromise;
  pollPromise = doPoll()
    .catch(() => ({ ok: false, error: "internal" }))
    .finally(() => {
      pollPromise = null;
    });
  return pollPromise;
}

function ensureAlarm() {
  try {
    chrome.alarms
      .get(POLL_ALARM)
      .then((existing) => {
        if (!existing) {
          chrome.alarms.create(POLL_ALARM, { delayInMinutes: 0.5, periodInMinutes: 0.5 });
        }
      })
      .catch(() => {});
  } catch (_err) {}
}

// ------------------------------------------------------------------ sender validation
function isExtensionPage(sender) {
  return Boolean(sender) && !sender.tab;
}

function isCfrSender(sender) {
  if (!sender || !sender.tab || typeof sender.tab.id !== "number") return false;
  const url = String(sender.url || sender.tab.url || "");
  return url.indexOf(CFR_ORIGIN + "/") === 0;
}

function isLocalAppSender(sender) {
  if (!sender || !sender.tab) return false;
  const url = String(sender.url || sender.tab.url || "");
  return LOCAL_ORIGINS.some((prefix) => url.indexOf(prefix) === 0);
}

// ------------------------------------------------------------------ message handlers
async function handleCfrReady(msg, sender) {
  const tabId = sender.tab.id;
  const state = await readState();
  const active = state.activeJob;
  if (!active) return { ok: true, activeJob: null };

  if (active.state === "ready_for_user") {
    if (active.tabId === tabId) {
      // Page navigated/reloaded while on CFR: ask the content script to verify whether
      // this is an order confirmation page before deciding to cancel.
      return {
        ok: true,
        activeJob: null,
        checkConfirmation: {
          jobId: active.jobId,
          captureScreenshot: Boolean(active.captureScreenshot),
          finalClicked: Boolean(active.awaitingConfirmation)
        }
      };
    }
    return { ok: true, activeJob: null };
  }

  if (active.openFailed) return { ok: true, activeJob: null };
  if (active.tabId == null) {
    const bound = await bindTab(active.job_id, tabId, true);
    if (!bound) return { ok: true, activeJob: null };
    return { ok: true, activeJob: bound };
  }
  if (active.tabId !== tabId) return { ok: true, activeJob: null };
  return { ok: true, activeJob: active };
}

async function handleJobStatus(msg, sender) {
  const tabId = sender.tab.id;
  const state = await readState();
  const active = state.activeJob;
  const token = state.bridgeToken;
  if (!token) return { ok: false, error: "unauthorized" };
  if (!active) return { ok: false, cancel_requested: true, status: "cancelled", error: "closed" };

  // ---------------- READY lock
  if (active.state === "ready_for_user") {
    if (active.tabId !== tabId) return { ok: false, error: "not_active_tab" };
    if (msg.jobId !== active.jobId) {
      return { ok: false, cancel_requested: true, status: "cancelled", error: "closed" };
    }
    if (msg.state === "ready_for_user") {
      return { ok: true, already: true, status: "ready_for_user" };
    }
    if (msg.state === "cancelled") {
      const message = "Comandă anulată din pagina CFR înainte de trimitere.";
      const result = await cancelLock(active, token, message);
      if (result === "unauthorized") {
        await handleUnauthorized(token);
        return { ok: false, error: "unauthorized" };
      }
      if (result === "transient") {
        await persistCancelMessage(active, message);
        return { ok: false, error: "network", retryable: true };
      }
      return { ok: true, status: "cancelled", cancel_requested: true };
    }
    return { ok: false, error: "locked" };
  }

  // ---------------- full active job
  if (active.tabId != null && active.tabId !== tabId) return { ok: false, error: "not_active_tab" };
  if (active.openFailed) return { ok: false, cancel_requested: true, status: "cancelled", error: "closed" };
  if (msg.jobId !== active.job_id) {
    return { ok: false, cancel_requested: true, status: "cancelled", error: "closed" };
  }
  if (active.tabId == null) {
    const bound = await bindTab(active.job_id, tabId, true);
    if (!bound) return { ok: false, cancel_requested: true, status: "cancelled", error: "closed" };
  }

  const payload = {
    state: String(msg.state || ""),
    stage: msg.stage == null ? null : String(msg.stage).slice(0, 40),
    message: msg.message == null ? null : String(msg.message).slice(0, 2000),
    action: msg.action == null ? null : String(msg.action).slice(0, 20)
  };
  if (msg.summary && typeof msg.summary === "object") {
    payload.summary = msg.summary;
  }
  if (msg.confirmation && typeof msg.confirmation === "object") {
    payload.confirmation = msg.confirmation;
  }

  const result = await api("/api/bridge/jobs/" + encodeURIComponent(active.job_id) + "/status", {
    method: "POST",
    token,
    body: payload
  });

  if (result.status === 401) {
    await handleUnauthorized(token);
    return { ok: false, error: "unauthorized" };
  }
  if (result.status === 404) {
    await clearActiveIf((aj) => aj.job_id === active.job_id);
    return { ok: false, status: 404, error: "not_found" };
  }
  if (result.ok && result.data) {
    if (result.data.cancel_requested && !result.data.ok) {
      await clearActiveIf((aj) => aj.job_id === active.job_id);
      return { ok: false, cancel_requested: true, status: "cancelled", error: "cancelled" };
    }
    if (result.data.ok) {
      if (payload.state === "ready_for_user") {
        await lockActive(active.job_id, tabId);
      } else if (payload.state === "failed" || payload.state === "cancelled") {
        await clearActiveIf((aj) => aj.job_id === active.job_id);
      }
      return { ok: true, status: result.data.status || payload.state };
    }
  }

  if (result.status === 409) {
    const got = await getBackendJob(token, active.job_id);
    if (got.kind === "unauthorized") {
      await handleUnauthorized(token);
      return { ok: false, error: "unauthorized" };
    }
    if (got.kind === "not_found") {
      await clearActiveIf((aj) => aj.job_id === active.job_id);
      return { ok: false, status: 404, error: "not_found" };
    }
    if (got.kind === "ok" && (got.status === "cancelled" || got.status === "completed" || got.status === "failed")) {
      await clearActiveIf((aj) => aj.job_id === active.job_id);
      await notifyClosed(tabId, active.job_id, got.status, null);
      // Do not make the content script overwrite the job-closed overlay.
      return { ok: true, closed: true, status: got.status };
    }
    return { ok: false, status: 409, error: "conflict", message: serverMessage(result, "") };
  }
  if (result.status === 0) {
    connection = { connected: false, error: "offline", checkedAt: Date.now() };
    return { ok: false, error: "network", retryable: true };
  }
  if (result.status >= 500) {
    return { ok: false, error: "server_error", retryable: true, status: result.status };
  }
  return {
    ok: false,
    status: result.status,
    error: "rejected",
    message: serverMessage(result, "Actualizarea nu a fost acceptată.")
  };
}

async function handleFinalButtonClicked(msg, sender) {
  const tabId = sender.tab.id;
  const state = await readState();
  const active = state.activeJob;
  if (!active || active.state !== "ready_for_user" || active.tabId !== tabId || active.jobId !== msg.jobId) {
    return { ok: false };
  }
  await chrome.storage.local.set({
    activeJob: Object.assign({}, active, {
      awaitingConfirmation: true,
      finalClickedAt: Date.now()
    })
  });
  return { ok: true };
}

async function handleJobConfirmed(msg, sender) {
  const tabId = sender.tab.id;
  const state = await readState();
  const active = state.activeJob;
  const token = state.bridgeToken;
  if (!token || !active || active.state !== "ready_for_user" || active.tabId !== tabId || active.jobId !== msg.jobId) {
    return { ok: false };
  }
  const jobId = active.jobId;
  const confirmation = {
    order_id: typeof msg.orderId === "string" ? msg.orderId.slice(0, 32) : "",
    confirmation_text:
      typeof msg.confirmationText === "string"
        ? msg.confirmationText.slice(0, 240)
        : "Comandă confirmată pe CFR Călători."
  };

  // Transition to completed first.
  await api("/api/bridge/jobs/" + encodeURIComponent(jobId) + "/status", {
    method: "POST",
    token,
    body: {
      state: "completed",
      stage: "confirmed",
      message: "Bilet emis / Comandă confirmată pe CFR Călători.",
      action: null,
      confirmation
    }
  });

  // Best-effort optional screenshot after confirmation if user opted in.
  if (active.captureScreenshot && sender.tab && typeof sender.tab.windowId === "number") {
    try {
      const dataUrl = await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: "png" });
      if (dataUrl && typeof dataUrl === "string" && dataUrl.startsWith("data:image/png;base64,")) {
        await api("/api/bridge/jobs/" + encodeURIComponent(jobId) + "/screenshot", {
          method: "POST",
          token,
          body: { data_url: dataUrl },
          timeoutMs: 12000
        });
      }
    } catch (_err) {}
  }

  await clearLock(active);
  return { ok: true, status: "completed" };
}

async function handleConfirmationNotFound(msg, sender) {
  const tabId = sender.tab.id;
  await closeReadyLock(
    tabId,
    "Tab-ul CFR a fost reîncărcat sau navigat fără confirmarea comenzii. Comanda a fost anulată; verifică în contul CFR dacă s-a emis biletul."
  );
  return { ok: true };
}

async function handleCfrLogin(msg, sender) {
  const tabId = sender.tab.id;
  const state = await readState();
  const active = state.activeJob;
  const token = state.bridgeToken;
  if (!token || !active || active.state === "ready_for_user") {
    return { ok: false, error: "not_active" };
  }
  if (active.tabId != null && active.tabId !== tabId) {
    return { ok: false, error: "not_active_tab" };
  }
  if (msg.jobId !== active.job_id) {
    return { ok: false, error: "wrong_job" };
  }
  const result = await api("/api/bridge/jobs/" + encodeURIComponent(active.job_id) + "/cfr-login", {
    method: "POST",
    token
  });
  if (result.status === 401) {
    await handleUnauthorized(token);
    return { ok: false, error: "unauthorized" };
  }
  if (!result.ok || !result.data || !result.data.email || !result.data.password) {
    return { ok: false, error: "unavailable" };
  }
  // Never store credentials in chrome.storage and never log them.
  return {
    ok: true,
    email: String(result.data.email),
    password: String(result.data.password)
  };
}

async function handlePair(msg) {
  const code = typeof msg.code === "string" ? msg.code.trim() : "";
  if (!code) {
    return { ok: false, error: "missing_code", message: "Introdu codul de conectare afișat în aplicația locală." };
  }
  const state = await readState();
  if (state.bridgeToken) {
    return {
      ok: false,
      error: "already_paired",
      message: "Extensia este deja conectată. Deconecteaz-o înainte de a o reconecta."
    };
  }
  const result = await api("/api/bridge/pair", {
    method: "POST",
    auth: false,
    body: { code }
  });
  if (result.status === 429) {
    return {
      ok: false,
      error: "rate_limited",
      message: serverMessage(result, "Prea multe încercări greșite. Așteaptă un minut și încearcă din nou.")
    };
  }
  if (result.status === 0) {
    return {
      ok: false,
      error: "offline",
      message: "Aplicația locală nu răspunde. Pornește-o cu „python run.py” și încearcă din nou."
    };
  }
  if (!result.ok || !result.data || typeof result.data.token !== "string") {
    return {
      ok: false,
      error: "invalid_code",
      message: serverMessage(result, "Cod de conectare greșit. Verifică codul afișat în aplicația locală.")
    };
  }
  await chrome.storage.local.set({ bridgeToken: result.data.token });
  connection = { connected: false, error: null, checkedAt: 0 };
  await pollNow();
  return { ok: true };
}

async function handleUnpair() {
  const state = await readState();
  const active = state.activeJob;
  const token = state.bridgeToken;
  if (active && token) {
    const id = activeId(active);
    const result = await api("/api/bridge/jobs/" + encodeURIComponent(id) + "/status", {
      method: "POST",
      token,
      body: {
        state: "cancelled",
        stage: "cancelled",
        message: "Extensia a fost deconectată de la aplicația locală. Comanda a fost anulată.",
        action: null
      }
    });
    if (result.status === 409) {
      const got = await getBackendJob(token, id);
      if (got.kind === "ok") await notifyClosed(active.tabId, id, got.status, null);
    } else if (result.ok || result.status === 404) {
      await notifyClosed(active.tabId, id, "cancelled", "Comanda a fost anulată.");
    } else {
      await notifyClosed(
        active.tabId,
        id,
        "cancelled",
        "Comanda a fost oprită fiindcă extensia a fost deconectată de la aplicația locală."
      );
    }
  }
  await chrome.storage.local.remove([KEY_TOKEN, KEY_ACTIVE]);
  connection = { connected: false, error: null, checkedAt: Date.now() };
  return { ok: true };
}

function summarizeActive(active) {
  if (!active) return null;
  if (active.state === "ready_for_user") {
    return { locked: true, jobId: active.jobId, state: "ready_for_user" };
  }
  const train = active.train && active.train.label ? active.train.label : "";
  const from = active.route && active.route.from ? active.route.from.name : "";
  const to = active.route && active.route.to ? active.route.to.name : "";
  const date = active.date && active.date.display ? active.date.display : "";
  return {
    locked: false,
    jobId: active.job_id || "",
    train,
    from,
    to,
    date,
    count: typeof active.count === "number" ? active.count : 0,
    openingFailed: Boolean(active.openFailed)
  };
}

async function handlePopupState() {
  const state = await readState();
  let paired = Boolean(state.bridgeToken);
  let connected = false;
  let error = null;
  if (paired) {
    const hb = await heartbeat(state.bridgeToken);
    connected = Boolean(hb.ok);
    if (!hb.ok) error = hb.error || "offline";
    if (hb.error === "unauthorized") {
      paired = false;
      error = null;
    }
  }
  return {
    ok: true,
    paired,
    connected,
    error,
    activeJob: summarizeActive(state.activeJob),
    apiBase: API_BASE
  };
}

// ------------------------------------------------------------------ runtime wiring
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return undefined;

  const reply = (promise, fallback) => {
    promise
      .then((res) => {
        try {
          sendResponse(res);
        } catch (_err) {}
      })
      .catch(() => {
        try {
          sendResponse(fallback);
        } catch (_err) {}
      });
    return true;
  };

  switch (msg.type) {
    case "cfr-ready": {
      if (!isCfrSender(sender)) return undefined;
      return reply(handleCfrReady(msg, sender), { ok: false, activeJob: null });
    }
    case "job-status": {
      if (!isCfrSender(sender)) return undefined;
      return reply(handleJobStatus(msg, sender), { ok: false, error: "invalid_sender" });
    }
    case "final-button-clicked": {
      if (!isCfrSender(sender)) return undefined;
      return reply(handleFinalButtonClicked(msg, sender), { ok: false });
    }
    case "job-confirmed": {
      if (!isCfrSender(sender)) return undefined;
      return reply(handleJobConfirmed(msg, sender), { ok: false });
    }
    case "confirmation-not-found": {
      if (!isCfrSender(sender)) return undefined;
      return reply(handleConfirmationNotFound(msg, sender), { ok: false });
    }
    case "cfr-login": {
      if (!isCfrSender(sender)) return undefined;
      return reply(handleCfrLogin(msg, sender), { ok: false });
    }
    case "pair": {
      if (!isExtensionPage(sender)) return undefined;
      return reply(handlePair(msg), { ok: false, error: "internal", message: "Eroare internă a extensiei." });
    }
    case "unpair": {
      if (!isExtensionPage(sender)) return undefined;
      return reply(handleUnpair(), { ok: false, error: "internal" });
    }
    case "get-popup-state": {
      if (!isExtensionPage(sender)) return undefined;
      return reply(handlePopupState(), { ok: false, error: "internal" });
    }
    case "poll-now": {
      if (!isLocalAppSender(sender)) return undefined;
      return reply(pollNow(), { ok: false, error: "internal" });
    }
    default:
      return undefined;
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === POLL_ALARM) pollNow();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  closeReadyLock(
    tabId,
    "Tab-ul CFR a fost închis înainte de trimiterea comenzii. Comanda a fost anulată; reia comanda din aplicația locală."
  ).catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo || !changeInfo.url) return;
  // Only cancel immediately if the locked tab leaves the CFR origin;
  // navigations within bilete.cfrcalatori.ro are checked for confirmation by handleCfrReady.
  if (String(changeInfo.url).indexOf(CFR_ORIGIN + "/") === 0) return;
  closeReadyLock(
    tabId,
    "Tab-ul CFR a părăsit site-ul CFR înainte de confirmarea comenzii. Comanda a fost anulată; verifică în contul CFR dacă s-a emis biletul."
  ).catch(() => {});
});

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarm();
  pollNow();
});

chrome.runtime.onStartup.addListener(() => {
  ensureAlarm();
  pollNow();
});

// Keep a periodic fallback poll alive even when no local UI tab is open.
ensureAlarm();
