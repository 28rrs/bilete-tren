/*
 * Pure helpers shared by the CFR content script.
 * No DOM/chrome APIs here so the same file can be unit-tested (see tests/test_pure_js.py).
 */
(function () {
  "use strict";

  const DIACRITICS = {
    "ă": "a", "â": "a", "î": "i", "ș": "s", "ş": "s", "ț": "t", "ţ": "t",
    "Ă": "a", "Â": "a", "Î": "i", "Ș": "s", "Ş": "s", "Ț": "t", "Ţ": "t",
    "–": "-", "—": "-", "‑": "-", "\u00a0": " "
  };

  function stripDiacritics(value) {
    let s = value == null ? "" : String(value);
    s = s.replace(/[ăâîșşțţĂÂÎȘŞȚŢ–—‑\u00a0]/g, (ch) => DIACRITICS[ch] || ch);
    s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return s.toLowerCase();
  }

  /** Lowercase + fold diacritics, preserve punctuation and single spaces. */
  function foldText(value) {
    return stripDiacritics(value).replace(/\s+/g, " ").trim();
  }

  /** Lowercase + fold diacritics + turn every punctuation run into a single space. */
  function foldKey(value) {
    return stripDiacritics(value).replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  }

  function escapeRegex(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // ------------------------------------------------------------------ money / price guard
  function parseAmount(raw) {
    let s = String(raw == null ? "" : raw).replace(/\s+/g, "");
    if (!s) return NaN;
    const negative = s.startsWith("-");
    if (negative) s = s.slice(1);
    const hasDot = s.includes(".");
    const hasComma = s.includes(",");
    if (hasDot && hasComma) {
      if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
        s = s.replace(/\./g, "").replace(/,/g, ".");
      } else {
        s = s.replace(/,/g, "");
      }
    } else if (hasComma) {
      const parts = s.split(",");
      if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2) {
        s = parts[0] + "." + parts[1];
      } else {
        s = s.replace(/,/g, "");
      }
    } else if (hasDot) {
      const parts = s.split(".");
      if (parts.length > 2) {
        s = parts.join("");
      }
      // A single dot is parsed as a decimal separator ("0.00", "34.42").
    }
    if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
    const value = Number(s);
    return negative ? -value : value;
  }

  const DUE_PATTERN = new RegExp(
    "(?:\\baveti\\s+de\\s+plata\\b" +
      "|\\btotal(?:\\s+de\\s+plata|\\s+to\\s+pay|\\s+due)?\\b" +
      "|\\bamount\\s+(?:due|to\\s+pay|payable)\\b" +
      "|\\bde\\s+plata\\b" +
      "|\\bto\\s+pay\\b)" +
      "\\s*:?\\s*(-?\\d[\\d.,]*)",
    "g"
  );

  /** Return all amounts announced as due/total from a (possibly diacritic) text. */
  function parseDueAmounts(text) {
    const folded = foldText(text);
    const matches = [];
    let m;
    DUE_PATTERN.lastIndex = 0;
    while ((m = DUE_PATTERN.exec(folded)) !== null) {
      const raw = m[1];
      matches.push({ raw, value: parseAmount(raw) });
    }
    return matches;
  }

  /**
   * Evaluate a price text. "zero" means explicit due/total amount(s) were found and ALL are zero.
   * Missing amounts are never treated as zero.
   */
  function evaluateDueText(text) {
    const matches = parseDueAmounts(text);
    if (!matches.length) {
      return { status: "missing", explicit: false, amounts: [], raw: [] };
    }
    const raw = matches.map((m) => m.raw);
    const amounts = matches.map((m) => m.value);
    const bad = amounts.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e-6);
    return {
      status: bad ? "nonzero" : "zero",
      explicit: true,
      amounts,
      raw
    };
  }

  // ------------------------------------------------------------------ final button label guard
  function evaluateFinalLabel(text) {
    const key = foldKey(text);
    if (!key) return { ok: false, reason: "missing" };
    if (/\b(plat\w*|payment\w*|pay|checkout)\b/.test(key)) {
      return { ok: false, reason: "payment" };
    }
    const acceptedExact = [
      "finalizeaza",
      "finalizeaza comanda",
      "trimite comanda",
      "confirma comanda",
      "emite bilet",
      "emite bilete",
      "emite biletele",
      "emite comanda",
      "pasul urmator",
      "continua",
      "next step",
      "submit",
      "submit order",
      "place order"
    ];
    if (acceptedExact.includes(key)) return { ok: true, reason: "ok" };
    if (/^(finalizeaza|trimite|confirma|emite)\b/.test(key)) return { ok: true, reason: "ok" };
    if (/^(submit|place) order\b/.test(key)) return { ok: true, reason: "ok" };
    return { ok: false, reason: "unknown" };
  }

  // ------------------------------------------------------------------ train matching
  function matchesTrain(text, train, allowBare) {
    const folded = foldText(text);
    const number = String(train && train.number ? train.number : "").replace(/^0+(?=\d)/, "");
    if (!number) return false;
    const bare = "(?<![0-9])0*" + escapeRegex(number) + "(?![0-9])";
    const category = String(train && train.category ? train.category : "").trim();
    if (!category) return new RegExp(bare).test(folded);
    const cat = escapeRegex(foldText(category));
    const withCategory = new RegExp("(?<![a-z0-9])" + cat + "[\\s.\\-]*0*" + escapeRegex(number) + "(?![0-9])");
    if (withCategory.test(folded)) return true;
    return Boolean(allowBare) && new RegExp(bare).test(folded);
  }

  // ------------------------------------------------------------------ passenger field classification
  const CNP_STRONG = /cnp|cod ?numeric ?personal|numeric ?personal|personal ?numeric ?code|codnumericpersonal|personalnumericcode|identity ?number|personal ?number/;
  const ID_STRONG = /id ?elev|id ?ul ?de ?elev|id ?de ?elev|elev ?id|cod ?elev|scholar ?id|scholar|student ?id|matricol|carnet|legitim|fidelity|fidelitate|card ?id|card ?number|numar ?card|nr ?card|pass ?number|pass ?id|passport|pasaport|identity ?card|series ?number|document ?number|document ?id|doc ?number|nr ?id|numar ?id|id ?number/;
  const BARE_ID_LABELS = ["id", "id elev", "cod", "cod elev", "legitimatie", "nr legitimatie", "nr id", "numar id", "serie", "seria"];
  const NAME_NEGATIVE = /username|user name|nume utilizator|utilizator|email|e mail|mail|telefon|phone|tel|parola|password|statie|station|ruta|route|tren|train|ora|time|data|date|numar|number|serie|series|card|cod|code|cnp|id elev|legitim|adresa|address|oras|city|judet|county|tara|country|firma|company|cui|iban/;
  const FIRST_NAME_RE = /(^| )(prenume|first ?name|firstname|given ?name)( |$)/;
  const LAST_NAME_RE = /(^| )(nume(?:le)?(?: de familie)?|last ?name|lastname|surname|family ?name)( |$)/;
  const FULL_NAME_RE = /(^| )(nume si prenume|nume prenume|full ?name|fullname)( |$)/;

  /** Classify a passenger input from its attributes + nearby label text. */
  function classifyPassengerField(descriptorText, labelOnlyText) {
    const key = foldKey(descriptorText);
    const labelKey = labelOnlyText ? foldKey(labelOnlyText) : "";
    if (!key && !labelKey) return "unknown";
    if (CNP_STRONG.test(key) || CNP_STRONG.test(labelKey)) return "cnp";
    if (ID_STRONG.test(key) || ID_STRONG.test(labelKey)) return "id";
    if (labelKey && BARE_ID_LABELS.includes(labelKey)) return "id";
    if (key && !NAME_NEGATIVE.test(key)) {
      if (FULL_NAME_RE.test(key)) return "full_name";
      if (FIRST_NAME_RE.test(key)) return "first_name";
      if (LAST_NAME_RE.test(key)) return "last_name";
    }
    return "unknown";
  }

  // ------------------------------------------------------------------ order confirmation detection
  const CONF_URL_RE = /\/(confirmare|confirmation|comanda-finalizata|order-confirmation|finalizare-comanda|succes|success)(\/|\?|$)/i;
  const CONF_NEGATIVE_RE = /eroare la comanda|comanda nu a putut|plata a esuat|tranzactia a esuat|payment failed|order failed|comanda anulata|order cancelled|nu mai sunteti autentificat|not logged in/;
  const CONF_PHRASE_RE = /comanda (?:dvs\.? |dumneavoastra )?a fost (?:finalizata|inregistrata|confirmata|emisa|procesata)|bilet(?:ul|ele) (?:a fost emis|au fost emise)|confirmare(?:a)? comenzii|confirmare comanda|tranzactie reusita|order (?:has been )?(?:confirmed|completed|placed)|ticket(?:s)? (?:has been |have been )?issued/;
  const ORDER_ID_RE = /(?:cod|id|numar|nr\.?)\s*(?:de\s*)?comanda\s*:?\s*([a-z0-9][a-z0-9\-_]{2,24})|\border\s*(?:id|no\.?|number|code)\s*:?\s*([a-z0-9][a-z0-9\-_]{2,24})/i;

  function detectConfirmation(url, text) {
    const rawUrl = String(url || "");
    const folded = foldText(text || "");
    if (CONF_NEGATIVE_RE.test(folded)) {
      return { confirmed: false, orderId: null, reason: "negative" };
    }
    const urlMatch = CONF_URL_RE.test(rawUrl);
    const phraseMatch = CONF_PHRASE_RE.test(folded);
    if (!urlMatch && !phraseMatch) {
      return { confirmed: false, orderId: null, reason: "none" };
    }
    let orderId = null;
    const rawText = String(text || "");
    const idMatch = ORDER_ID_RE.exec(foldText(rawText));
    if (idMatch) {
      const candidate = (idMatch[1] || idMatch[2] || "").trim().toUpperCase();
      if (candidate && !/^[1-9]\d{12}$/.test(candidate)) {
        orderId = candidate;
      }
    }
    return {
      confirmed: true,
      orderId,
      reason: phraseMatch ? "phrase" : "url"
    };
  }

  // ------------------------------------------------------------------ schedule times extraction
  const TIME_PAIR_RE = /\b([01]?\d|2[0-3]):([0-5]\d)\b/g;

  function extractScheduleTimes(text) {
    const raw = String(text || "");
    const found = [];
    let m;
    TIME_PAIR_RE.lastIndex = 0;
    while ((m = TIME_PAIR_RE.exec(raw)) !== null) {
      const hh = m[1].padStart(2, "0");
      found.push(hh + ":" + m[2]);
      if (found.length >= 4) break;
    }
    if (found.length >= 2) {
      return { departureTime: found[0], arrivalTime: found[1] };
    }
    if (found.length === 1) {
      return { departureTime: found[0], arrivalTime: null };
    }
    return { departureTime: null, arrivalTime: null };
  }

  // ------------------------------------------------------------------ class & fare classifiers (IR + Regio)
  const SLEEPER_TEXT_RE = /\b(dormit|cuseta|sleeper|couchette|business|biciclet\w*|cain\w*|cabina|pat)\b/;
  const SLEEPER_KEY_RE = /^(BC\d*|WL[A-Z0-9]*|C|D|W|S|T)($|&)/i;
  const FIRST_KEY_RE = /^(A|1|N&A|N&1)($|&)/i;
  const FIRST_TEXT_RE = /\b(clasa|cl\.?|cls\.?)\s*(a\s*)?(1|(?<!i)i(?!i))(\s*-?\s*a)?\b|\b(first|1st)\s+class\b/;
  const FIRST_KEYS_EXACT = ["1", "i", "1a", "a 1 a", "a i a"];
  const SECOND_KEY_RE = /^(B|2|N&B|N&2)($|&)/i;
  const SECOND_TEXT_RE = /\b(clasa|cl\.?|cls\.?)\s*(a\s*)?(2|ii)(\s*-?\s*a)?\b|\b(second|2nd)\s+class\b/;
  const SECOND_KEYS_EXACT = ["2", "ii", "2a", "a 2 a", "a ii a"];

  function classifyClassOption(serviceKey, text) {
    const key = String(serviceKey == null ? "" : serviceKey).trim();
    const folded = foldText(text);
    const shortKey = foldKey(text);

    if (SLEEPER_TEXT_RE.test(folded) || (key && SLEEPER_KEY_RE.test(key))) {
      return "sleeper";
    }
    if ((key && FIRST_KEY_RE.test(key)) || FIRST_TEXT_RE.test(folded) || FIRST_KEYS_EXACT.includes(shortKey)) {
      return "first";
    }
    if ((key && SECOND_KEY_RE.test(key)) || SECOND_TEXT_RE.test(folded) || SECOND_KEYS_EXACT.includes(shortKey)) {
      return "second";
    }
    return "other";
  }

  function classifyFareCategory(fareAttr, labelText) {
    const attr = foldText(fareAttr);
    const text = foldText(labelText);
    const combined = (attr + " " + text).trim();
    if (!combined) return "unknown";
    if (/scholarticket|\b(elev|elevi|scolar|scholar|pupil)\b/.test(combined)) return "scholar";
    if (/studentticket|\bstudent\w*\b/.test(combined)) return "student";
    if (/childticket|\b(copil|copii|child\w*)\b/.test(combined)) return "child";
    if (/wholeticket|\b(adult\w*|intreg\w*|whole)\b/.test(combined)) return "adult";
    if (/\b(pensionar\w*|senior\w*|cain\w*|biciclet\w*|dog|bike)\b/.test(combined)) return "other";
    return "unknown";
  }

  // ------------------------------------------------------------------ checkbox safety (NEVER tick PRM / optional fields)
  const FORBIDDEN_CHECKBOX_RE =
    /\b(prm|asistenta|mobilitate|dizabilit\w*|handicap\w*|scaun\s+cu\s+rotile|wheelchair|reduced\s+mobility|special\s+assistance|newsletter|marketing|promoti\w*|comercial\w*|publicit\w*|abonare|reclam\w*|offers|factura|facturare|invoice|preferint\w*|salveaz\w*|save|biciclet\w*|cain\w*|animal\w*|bagaj\w*|asigurare|insurance)\b|asistentaprm|prmassistance|prm_assistance/;
  const TERMS_CHECKBOX_RE =
    /\b(termen\w*|conditi\w*|sunt\s+de\s+acord|am\s+citit|regulament\w*|politica\s+de\s+confidentialitate|terms\s+and\s+conditions|i\s+agree)\b/;

  function isForbiddenCheckbox(text) {
    return FORBIDDEN_CHECKBOX_RE.test(foldText(text));
  }

  function shouldAutoCheckCheckbox(text) {
    const folded = foldText(text);
    if (!folded) return false;
    if (FORBIDDEN_CHECKBOX_RE.test(folded)) return false;
    return TERMS_CHECKBOX_RE.test(folded);
  }

  globalThis.CfrPure = {
    stripDiacritics,
    foldText,
    foldKey,
    parseAmount,
    parseDueAmounts,
    evaluateDueText,
    evaluateFinalLabel,
    matchesTrain,
    classifyPassengerField,
    classifyClassOption,
    classifyFareCategory,
    isForbiddenCheckbox,
    shouldAutoCheckCheckbox,
    detectConfirmation,
    extractScheduleTimes
  };
})();
