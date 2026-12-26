/*
 * Lightweight bridge from the local app page to the extension service worker.
 * While the local UI is open it pings the worker every 2.5 s so the worker can
 * report status changes (including cancels/completions made in the UI) quickly.
 * It never handles secrets; it only forwards a "poll-now" wake signal.
 */
(function () {
  "use strict";
  if (globalThis.__cfrFreeLocalPingLoaded) return;
  globalThis.__cfrFreeLocalPingLoaded = true;

  let lastSent = 0;

  function ping(reason) {
    const now = Date.now();
    if (now - lastSent < 300) return;
    lastSent = now;
    try {
      chrome.runtime.sendMessage({ type: "poll-now", reason }, () => {
        // Reading lastError prevents "Unchecked runtime.lastError" noise when
        // the worker is restarting or the extension was reloaded.
        void chrome.runtime.lastError;
      });
    } catch (_err) {}
  }

  window.addEventListener(
    "message",
    (event) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== "cfr-free-app") return;
      if (data.type === "job-created" || data.type === "job-updated" || data.type === "wake") {
        ping("event");
        setTimeout(() => ping("event-followup"), 420);
      }
    },
    false
  );

  const timer = setInterval(() => ping("interval"), 2500);
  window.addEventListener("pagehide", () => clearInterval(timer));
  window.addEventListener("focus", () => ping("focus"));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) ping("visible");
  });

  ping("load");
})();
