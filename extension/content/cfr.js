/*
 * CFR content script entry point: search results -> buying wizard driver -> READY.
 * Loaded after pure.js, core.js and steps.js.
 * This file never triggers the final order action.
 */
(function () {
  "use strict";

  const A = globalThis.CfrApp;
  if (!A) return;
  const P = A.P;

  // ------------------------------------------------------------------ URL detection
  function normalizePath(pathname) {
    let p = String(pathname || "");
    try {
      p = decodeURIComponent(p);
    } catch (_err) {}
    return p.toLowerCase().replace(/\/+$/, "");
  }

  function isBuyingPage() {
    return /\/buying(\/|$)/i.test(location.pathname || "");
  }

  function isResultsPage(job) {
    try {
      const target = new URL(job.search_url);
      return normalizePath(location.pathname) === normalizePath(target.pathname);
    } catch (_err) {
      return false;
    }
  }

  // ------------------------------------------------------------------ search results helpers
  function resultsRoot() {
    return document.getElementById("div-results");
  }

  function loadingResultsVisible() {
    return A.isVisible(document.getElementById("div-loading-results"));
  }

  function isCaptchaVisible() {
    if (A.isVisible(document.getElementById("div-recaptcha-v2"))) return true;
    const title = P.foldText(document.title || "");
    if (/just a moment|attention required/.test(title)) return true;
    const challenge = document.getElementById("challenge-form") || document.getElementById("challenge-running");
    if (A.isVisible(challenge)) return true;
    return false;
  }

  function searchErrorText() {
    const selectors = ["#div-error", "#div-error-standard", "#div-error-no-internet"];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && A.isVisible(el)) {
        const txt = A.normText(el.innerText || el.textContent || "");
        if (txt) return txt.slice(0, 200);
      }
    }
    const root = resultsRoot();
    if (root && !loadingResultsVisible()) {
      const txt = A.normText(root.innerText || "");
      if (txt.length > 0 && txt.length < 500 && /ReCaptchaFailed|ServiceTemporarilyUnavailable|service temporarily unavailable|temporar indisponibil/i.test(txt)) {
        return txt.slice(0, 200);
      }
    }
    return null;
  }

  function resultsLoaded() {
    const root = resultsRoot();
    if (!root || loadingResultsVisible()) return false;
    if (!root.querySelector("*") && !A.normText(root.innerText || "")) return false;
    const clickable = root.querySelector('a, button, input[type="button"], input[type="submit"], [role="button"], .btn');
    if (clickable) return true;
    return A.normText(root.innerText || "").length > 15;
  }

  const CLICKABLE_SELECTOR =
    'a, button, input[type="button"], input[type="submit"], [role="button"], [onclick], .btn';

  function visibleClickables(root) {
    return Array.from(root.querySelectorAll(CLICKABLE_SELECTOR)).filter(
      (el) => A.isVisible(el) && !A.isDisabled(el)
    );
  }

  const BUY_RE = /(cump[ao]r|selecteaz|alege|rezerv|\bbuy\b|\bbook\b|\bselect\b|\bchoose\b|\bcontinu)/;

  function ownLabel(el) {
    return P.foldText(
      [el.innerText || "", el.value || "", el.getAttribute("aria-label") || "", el.getAttribute("title") || ""].join(" ")
    );
  }

  function hasBuyLikeCandidate() {
    const root = resultsRoot();
    if (!root) return false;
    return visibleClickables(root).some((el) => BUY_RE.test(ownLabel(el)));
  }

  function hasNoResultsMessage(text) {
    const folded = P.foldText(text || "");
    return /nu exista|nu sunt|nu am gasit|nu s-a gasit|nu s-a putut|no trains|no results|no routes|no journeys|nimic/.test(folded);
  }

  async function waitForResults(job) {
    let deadline = Date.now() + 90000;
    for (;;) {
      A.checkCancelled();
      if (isCaptchaVisible()) {
        await A.pauseForUser(
          "captcha",
          "captcha",
          "CFR cere o verificare de securitate (CAPTCHA/Cloudflare). Rezolv-o manual în pagina CFR — extensia nu ocolește verificările. După ce rezultatele apar sau verificarea dispare, apasă „Am rezolvat — continuă”.",
          {
            title: "Rezolvă verificarea de securitate CFR",
            continueLabel: "Am rezolvat — continuă",
            autoResume: () => !isCaptchaVisible() || isBuyingPage()
          }
        );
        deadline = Date.now() + 90000;
        continue;
      }
      const errText = searchErrorText();
      if (errText) {
        const isTransient = /no.?internet|temporar(?:ily)?\s+(?:unavailable|indisponibil)|eroare\s+de\s+retea/i.test(errText);
        if (isTransient && !isCaptchaVisible()) {
          const retryKey = "cfr_retry_" + job.job_id;
          let retries = 0;
          try {
            retries = parseInt(sessionStorage.getItem(retryKey) || "0", 10) || 0;
          } catch (_err) {}
          if (retries < 2) {
            try {
              sessionStorage.setItem(retryKey, String(retries + 1));
            } catch (_err) {}
            await A.report(
              "in_progress",
              "search_retry",
              "Eroare temporară de rețea la încărcarea rezultatelor — reîncerc (" + (retries + 1) + "/2)..."
            );
            A.showWorking("Eroare temporară — reîncarc căutarea (" + (retries + 1) + "/2)...");
            await A.sleep(2500);
            A.checkCancelled();
            window.location.assign(job.search_url);
            return;
          }
        }
        const action = /recaptcha|captcha|cloudflare|verificare|challenge/i.test(errText) ? "captcha" : "manual";
        await A.pauseForUser(
          action,
          "search_error",
          "CFR a afișat o eroare la căutare: „" +
            errText +
            "”. Reîncarcă pagina CFR sau așteaptă reîncărcarea automată, rezolvă verificarea dacă apare, apoi apasă „Am rezolvat — continuă”.",
          "CFR a afișat o eroare la căutare: „" + errText + "”. Rezolvă în pagina CFR, apoi apasă „Am rezolvat — continuă”.",
          {
            title: "Eroare la căutarea CFR",
            continueLabel: "Am rezolvat — continuă",
            autoResume: () => !isCaptchaVisible() && (resultsLoaded() || isBuyingPage())
          }
        );
        deadline = Date.now() + 90000;
        continue;
      }
      if (resultsLoaded()) {
        const root = resultsRoot();
        const text = A.normText((root && root.innerText) || "");
        if (hasNoResultsMessage(text) && !hasBuyLikeCandidate()) {
          throw new A.StopError(
            "CFR nu a găsit trenuri pe ruta " +
              job.route.from.name +
              " → " +
              job.route.to.name +
              " în data " +
              job.date.display +
              ". Verifică data și ruta în aplicația locală."
          );
        }
        return;
      }
      if (Date.now() > deadline) {
        await A.pauseForUser(
          "manual",
          "search_timeout",
          "Rezultatele CFR nu au apărut în 90 de secunde. Verifică pagina (verificare de securitate, eroare de rețea, conexiune), rezolvă, apoi apasă „Am rezolvat — continuă”.",
          { title: "Rezultatele întârzie", continueLabel: "Am rezolvat — continuă" }
        );
        deadline = Date.now() + 90000;
      }
      await A.sleep(350);
    }
  }

  function findTrainTargets(job) {
    const root = resultsRoot();
    if (!root) return [];
    const clickables = visibleClickables(root);
    if (!clickables.length) return [];
    const buyLikes = clickables.filter((el) => BUY_RE.test(ownLabel(el)));
    const fromKey = P.foldKey(job.route.from.name);
    const toKey = P.foldKey(job.route.to.name);

    for (const allowBare of [false, true]) {
      const hits = [];
      const chosenEls = new Set();

      // Preferred: a buy-like button whose nearest result block mentions the wanted train.
      for (const el of buyLikes) {
        let node = el.parentElement;
        let block = null;
        for (let depth = 0; depth < 9 && node && node !== root.parentElement && node !== document.body; depth++, node = node.parentElement) {
          const text = node.innerText || "";
          if (text.length > 4000) break;
          // Never climb into a container holding another buy-like control: that would be
          // the results list or a group of rows, not this train's own result block.
          let contained = 0;
          for (const other of buyLikes) {
            if (node.contains(other)) contained++;
          }
          if (contained > 1) break;
          if (P.matchesTrain(text, job.train, allowBare)) {
            block = node;
            break;
          }
        }
        if (!block) continue;
        const blockKey = P.foldKey(block.innerText || "");
        let score = 0;
        if (fromKey && blockKey.includes(fromKey)) score += 2;
        if (toKey && blockKey.includes(toKey)) score += 2;
        const own = ownLabel(el);
        if (/cump[ao]r|\bbuy\b|\bbook\b/.test(own)) score += 3;
        else score += 1;
        score -= Math.min(3, Math.floor(blockKey.length / 300));
        hits.push({ el, block, score });
        chosenEls.add(el);
      }

      // Also accept a clickable element whose own short text is the wanted train
      // (the results page may make the train number/row itself clickable).
      for (const el of clickables) {
        if (chosenEls.has(el)) continue;
        const own = ownLabel(el);
        if (!own || own.length > 90) continue;
        if (!P.matchesTrain(own, job.train, allowBare)) continue;
        let score = allowBare ? 0 : 1;
        const rowText = P.foldKey((el.parentElement && el.parentElement.innerText) || "");
        if (fromKey && rowText.includes(fromKey)) score += 1;
        if (toKey && rowText.includes(toKey)) score += 1;
        hits.push({ el, block: el.parentElement || el, score });
        chosenEls.add(el);
      }

      if (hits.length) {
        hits.sort((a, b) => b.score - a.score);
        return hits;
      }
    }
    return [];
  }

  async function runSearchFlow(job) {
    await A.report("in_progress", "search_wait", "Aștept rezultatele căutării CFR pentru trenul " + job.train.label + "...");
    A.showWorking("Aștept rezultatele căutării CFR...");
    await waitForResults(job);

    const targets = findTrainTargets(job);
    if (!targets.length) {
      throw new A.StopError(
        "Nu am găsit butonul de cumpărare pentru trenul " +
          job.train.label +
          " în rezultatele CFR. Verifică dacă trenul circulă în data aleasă sau dacă pagina CFR s-a schimbat; comanda a fost oprită."
      );
    }
    await A.report("in_progress", "select_train", "Selectez trenul " + job.train.label + " din rezultate...");
    A.showWorking("Selectez trenul " + job.train.label + "...");
    const chosenTarget = targets[0];
    if (chosenTarget.block) {
      const times = P.extractScheduleTimes(chosenTarget.block.innerText || "");
      if (times && (times.departureTime || times.arrivalTime)) {
        A.state.scheduleTimes = times;
        try {
          sessionStorage.setItem("cfr_times_" + job.job_id, JSON.stringify(times));
        } catch (_err) {}
      }
    }
    const el = chosenTarget.el;
    if (!document.contains(el)) {
      throw new A.StopError("Butonul de cumpărare pentru " + job.train.label + " nu mai este disponibil în pagină. Reia comanda.");
    }
    A.clickEl(el);
    const moved = await A.waitFor(() => isBuyingPage() || A.visibleStep() !== null || !isResultsPage(job), {
      timeout: 15000,
      interval: 250
    });
    if (!moved) {
      await A.pauseForUser(
        "manual",
        "select_train_manual",
        "Butonul de cumpărare pentru " +
          job.train.label +
          " a fost apăsat, dar pagina CFR nu a trecut la pașii de comandă. Verifică pagina: apasă tu butonul de cumpărare al trenului " +
          job.train.label +
          ", apoi apasă „Am selectat trenul — continuă”.",
        {
          title: "Continuă selectarea trenului",
          continueLabel: "Am selectat trenul — continuă",
          autoResume: () => isBuyingPage() || A.visibleStep() !== null || !isResultsPage(job)
        }
      );
    }
  }

  // ------------------------------------------------------------------ buying wizard driver
  async function waitForVisibleStep() {
    let deadline = Date.now() + 15000;
    for (;;) {
      A.checkCancelled();
      const step = A.visibleStep();
      if (step) return step;
      if (Date.now() > deadline) {
        await A.pauseForUser(
          "manual",
          "buying_wait",
          "Pagina CFR nu afișează pașii comenzii. Verifică dacă ești autentificat și dacă pagina s-a încărcat, rezolvă, apoi apasă „Reîncearcă”.",
          {
            title: "Pașii comenzii nu apar",
            continueLabel: "Reîncearcă",
            autoResume: () => A.visibleStep() !== null
          }
        );
        deadline = Date.now() + 15000;
      }
      await A.sleep(250);
    }
  }

  A.runBuyingFlow = async function runBuyingFlow(job) {
    for (let guard = 0; guard < 30; guard++) {
      A.checkCancelled();
      const step = await waitForVisibleStep();
      if (step === 2) {
        await A.doStep2(job);
      } else if (step === 3) {
        await A.doStep3(job);
      } else if (step === 4) {
        await A.doStep4(job);
      } else if (step === 5) {
        await A.doStep5(job);
      } else if (step === 6) {
        await A.doStep6(job);
      } else if (step === 7) {
        await A.doStep7(job);
        return; // READY: automation stops here.
      }
    }
    throw new A.StopError("Comanda nu a avansat după mai multe încercări. Reia comanda din aplicația locală.");
  };

  // ------------------------------------------------------------------ unexpected CFR page
  async function handleOtherPage(job) {
    await A.pauseForUser(
      "manual",
      "unexpected_page",
      "Pagina CFR deschisă nu este nici rezultatele căutării, nici pașii de comandă pentru " +
        job.train.label +
        ". Apasă „Mergi la căutarea comenzii” pentru a reveni la căutarea pregătită sau anulează comanda.",
      {
        title: "Ești pe altă pagină CFR",
        continueLabel: "Mergi la căutarea comenzii",
        autoResume: () => isBuyingPage() || A.visibleStep() !== null || isResultsPage(job)
      }
    );
    if (isBuyingPage() || A.visibleStep() !== null || isResultsPage(job)) return;
    try {
      window.location.assign(job.search_url);
    } catch (_err) {}
  }

  async function driveJob(job) {
    for (let round = 0; round < 6; round++) {
      A.checkCancelled();
      if (isBuyingPage() || A.visibleStep() !== null) {
        await A.runBuyingFlow(job);
        return;
      }
      if (isResultsPage(job)) {
        await runSearchFlow(job);
        continue;
      }
      await handleOtherPage(job);
      return;
    }
    throw new A.StopError("Pagina CFR nu a ajuns la pașii de comandă. Reia comanda din aplicația locală.");
  }

  // ------------------------------------------------------------------ lifecycle
  async function runJob(job) {
    if (A.state.running || A.state.cancelled) return;
    A.state.running = true;
    A.state.job = job;
    try {
      await A.report("in_progress", "started", "Extensia a preluat comanda și verifică pagina CFR.");
      await driveJob(job);
    } catch (err) {
      if (err instanceof A.CancelledError) {
        // Overlay already updated by cancelFromOverlay / background job-closed.
      } else if (err instanceof A.StopError) {
        await A.failJob(err.userMessage || err.message);
      } else if (err instanceof A.ReportError) {
        A.showLocalFailure(err.message || "Conexiunea cu aplicația locală s-a pierdut.");
      } else {
        await A.failJob(
          "Eroare neașteptată în extensie (" + (err && err.name ? err.name : "eroare") + "). Comanda a fost oprită fără a trimite nimic."
        );
      }
    } finally {
      A.state.running = false;
    }
  }

  async function checkConfirmationAfterLoad(info) {
    const started = Date.now();
    let conf = null;
    while (Date.now() - started < 15000) {
      const text = (document.body && document.body.innerText) || "";
      conf = P.detectConfirmation(location.href, text);
      if (conf && conf.confirmed) break;
      if (document.readyState === "complete" && text.trim().length > 20 && Date.now() - started > 3000) {
        break;
      }
      await A.sleep(400);
    }
    if (conf && conf.confirmed) {
      try {
        sessionStorage.removeItem("cfr_times_" + info.jobId);
      } catch (_err) {}
      A.renderOverlay(
        "done",
        "Bilet emis — comandă confirmată",
        "CFR a confirmat comanda" +
          (conf.orderId ? " (cod " + conf.orderId + ")" : "") +
          ". Emailul oficial va sosi în contul tău CFR.",
        { hideLabel: "Ascunde panoul", showCancel: false }
      );
      await A.sendMessage({
        type: "job-confirmed",
        jobId: info.jobId,
        orderId: conf.orderId || "",
        confirmationText: "Comandă confirmată pe CFR Călători."
      });
      return;
    }
    await A.sendMessage({
      type: "confirmation-not-found",
      jobId: info.jobId,
      finalClicked: Boolean(info.finalClicked)
    });
  }

  async function init() {
    const resp = await A.sendMessage({ type: "cfr-ready", href: location.href });
    if (!resp) return;
    if (resp.checkConfirmation && resp.checkConfirmation.jobId) {
      await checkConfirmationAfterLoad(resp.checkConfirmation);
      return;
    }
    if (!resp.activeJob) return;
    const job = resp.activeJob;
    if (!job || typeof job !== "object" || !job.job_id || !Array.isArray(job.beneficiaries) || !job.train || !job.route || !job.date) {
      return;
    }
    if (A.state.running || A.state.job) return;
    await runJob(job);
  }

  init().catch(() => {});
})();
