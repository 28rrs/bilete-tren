/* Popup UI. Talks only to the extension service worker; never reads tokens or secrets. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const statusBox = $("statusBox");
  const statusTitle = $("statusTitle");
  const statusText = $("statusText");
  const pairBox = $("pairBox");
  const pairForm = $("pairForm");
  const pairCode = $("pairCode");
  const pairBtn = $("pairBtn");
  const pairMsg = $("pairMsg");
  const activeBox = $("activeBox");
  const activePill = $("activePill");
  const activeTitle = $("activeTitle");
  const activeText = $("activeText");
  const openAppBtn = $("openAppBtn");
  const refreshBtn = $("refreshBtn");
  const unpairBtn = $("unpairBtn");

  const APP_URL = "http://127.0.0.1:8000/";

  function send(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          const lastError = chrome.runtime.lastError;
          if (lastError) resolve({ ok: false, error: "no_worker" });
          else resolve(response || { ok: false, error: "no_response" });
        });
      } catch (_err) {
        resolve({ ok: false, error: "no_worker" });
      }
    });
  }

  function setStatus(kind, title, text) {
    statusBox.className = "status status-" + kind;
    statusTitle.textContent = title;
    statusText.textContent = text || "";
  }

  function renderActive(active) {
    if (!active) {
      activeBox.hidden = true;
      activeTitle.textContent = "";
      activeText.textContent = "";
      return;
    }
    activeBox.hidden = false;
    if (active.locked) {
      if (activePill) {
        activePill.className = "pill pill-ready";
        activePill.textContent = "Pregătit";
      }
      activeTitle.textContent = "Bilet pregătit — apasă butonul final în CFR";
      activeText.textContent =
        "Verifică datele din tabul CFR și apasă tu butonul final. După confirmare, extensia marchează automat biletul ca emis.";
      return;
    }
    if (active.openingFailed) {
      if (activePill) {
        activePill.className = "pill";
        activePill.textContent = "Eroare tab";
      }
      activeTitle.textContent = "Tab CFR indisponibil";
      activeText.textContent =
        "Extensia nu a putut deschide tabul CFR. Anulează comanda din aplicația locală și încearcă din nou.";
      return;
    }
    if (activePill) {
      activePill.className = "pill";
      activePill.textContent = "În lucru";
    }
    const route = active.from && active.to ? " · " + active.from + " → " + active.to : "";
    const when = active.date ? " · " + active.date : "";
    const people = active.count ? " · " + active.count + (active.count === 1 ? " elev" : " elevi") : "";
    activeTitle.textContent = "Comandă în lucru" + (active.train ? ": " + active.train : "");
    activeText.textContent = "Urmărește tabul CFR din Brave" + route + when + people + ".";
  }

  async function refresh() {
    refreshBtn.disabled = true;
    const res = await send({ type: "get-popup-state" });
    refreshBtn.disabled = false;

    if (!res || !res.ok) {
      setStatus(
        "error",
        "Extensia nu răspunde",
        "Reîncarcă extensia din brave://extensions sau redeschide popup-ul."
      );
      pairBox.hidden = true;
      unpairBtn.hidden = true;
      activeBox.hidden = true;
      return;
    }

    if (!res.paired) {
      setStatus(
        "off",
        "Extensia nu este conectată",
        "Conecteaz-o cu codul afișat în aplicația locală."
      );
      pairBox.hidden = false;
      unpairBtn.hidden = true;
      activeBox.hidden = true;
      return;
    }

    pairBox.hidden = true;
    unpairBtn.hidden = false;
    if (res.connected) {
      setStatus(
        "ok",
        "Conectată la aplicația locală",
        "Extensia este gata să preia comenzi din aplicație."
      );
    } else if (res.error === "unauthorized") {
      setStatus(
        "warn",
        "Reconectare necesară",
        "Aplicația locală nu mai recunoaște extensia. Introdu din nou codul afișat în aplicație."
      );
      pairBox.hidden = false;
      unpairBtn.hidden = true;
    } else {
      setStatus(
        "warn",
        "Aplicația locală nu răspunde",
        "Pornește aplicația cu „python run.py” în folderul proiectului, apoi apasă „Reîncarcă starea”."
      );
    }
    renderActive(res.activeJob);
  }

  pairCode.addEventListener("input", () => {
    pairMsg.textContent = "";
    pairMsg.classList.remove("ok");
  });

  pairForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    pairMsg.textContent = "";
    pairMsg.classList.remove("ok");
    const raw = pairCode.value.trim();
    const compact = raw.replace(/[^0-9a-fA-F]/g, "");
    if (compact.length !== 12) {
      pairMsg.textContent = "Codul are forma XXXX-XXXX-XXXX (12 caractere hexazecimale).";
      pairCode.focus();
      return;
    }
    pairBtn.disabled = true;
    pairCode.disabled = true;
    const res = await send({ type: "pair", code: raw });
    pairBtn.disabled = false;
    pairCode.disabled = false;
    if (res && res.ok) {
      pairCode.value = "";
      pairMsg.textContent = "";
      await refresh();
      return;
    }
    pairMsg.textContent = (res && res.message) || "Conectarea nu a reușit. Încearcă din nou.";
    pairCode.value = "";
    pairCode.focus();
    if (res && res.error === "already_paired") await refresh();
  });

  refreshBtn.addEventListener("click", () => {
    refresh();
  });

  openAppBtn.addEventListener("click", () => {
    try {
      chrome.tabs.create({ url: APP_URL });
    } catch (_err) {}
  });

  unpairBtn.addEventListener("click", async () => {
    const ok = window.confirm(
      "Deconectezi extensia de la aplicația locală? Orice comandă activă pornită de extensie va fi anulată."
    );
    if (!ok) return;
    unpairBtn.disabled = true;
    await send({ type: "unpair" });
    unpairBtn.disabled = false;
    pairMsg.textContent = "";
    await refresh();
  });

  refresh();
})();
