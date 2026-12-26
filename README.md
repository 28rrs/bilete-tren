# Bilete CFR Elevi — Asistent Local + Extensie Browser

Asistent local pentru pregătirea rapidă a biletelor **gratuite pentru elevi (clasa a 2-a, 0 Lei)** pe site-ul oficial **CFR Călători** (`bilete.cfrcalatori.ro`), folosind un server Python local (`FastAPI`), o interfață web modernă și o extensie de browser (Manifest V3).

---

## Ce face aplicația

1. **Gestionează unul sau mai mulți pasageri (elevi)** din fișierul local `cfr.txt` — poți adăuga, edita, șterge sau selecta mai multe persoane (ID elev + CNP) pentru aceeași călătorie, fără ca datele reale să fie afișate complet în interfață.
2. **Interfață web locală în 3 pași, fără scroll** (stil *Apple Liquid Glass* pe fundal negru, optimizată pentru PC și telefon):
   - **Pasageri**: alegi cine călătorește (unul sau mai mulți elevi).
   - **Călătorie**: alegi stația de plecare, destinația, data (cu scurtături *Azi / Mâine / Poimâine / Weekend*) și numărul trenului.
   - **Recapitulare**: verifici rezumatul complet și trimiți comanda către extensie.
3. **Automatizare sigură în browser** pe `bilete.cfrcalatori.ro`:
   - Selectează trenul, **clasa a 2-a** (inclusiv opțiunile pentru trenuri Regio `N&B`) și categoria de reducere **Elev** pentru numărul exact de pasageri.
   - **Verifică strict prețul (`0 Lei`)**: dacă suma de plată este mai mare de `0 Lei`, comanda se oprește complet și nu merge mai departe.
   - **Nu bifează niciodată opțiuni nedorite** precum *Asistență PRM* (persoane cu mobilitate redusă).
   - Completează automat ID-urile și CNP-urile elevilor selectați.
   - **Se oprește obligatoriu la ultimul pas**, înainte de emiterea efectivă a biletului — **tu apeși butonul final** de confirmare/emitere.
   - **Nu ocolește CAPTCHA / verificări anti-bot**: dacă apare o verificare Cloudflare/CAPTCHA sau sesiunea este expirată, extensia ia pauză, te anunță și continuă doar după ce rezolvi tu în browser.

---

## Compatibilitate browsere

> **Nu funcționează doar în Brave.**

Extensia este construită pe standardul **Chromium Manifest V3** (`chrome.*` API standard), fără funcții proprietare Brave.

| Browser | Compatibilitate | Pagina de extensii |
| --- | --- | --- |
| **Brave** | Complet suportat (deschis prioritar de `run.py` dacă e instalat) | `brave://extensions` |
| **Google Chrome** | Complet suportat | `chrome://extensions` |
| **Microsoft Edge** | Complet suportat | `edge://extensions` |
| **Opera / Opera GX** | Complet suportat | `opera://extensions` |
| **Vivaldi** | Complet suportat | `vivaldi://extensions` |
| **Arc** | Complet suportat | `arc://extensions` |
| **Firefox / Safari** | Nu este suportat direct fără adaptări de manifest | — |

> **Notă despre pornirea automată:** `run.py` încearcă mai întâi să deschidă `http://127.0.0.1:8000` în Brave; dacă Brave nu este instalat, deschide automat browserul implicit al sistemului (Chrome, Edge etc.). Dacă ai instalat Brave dar vrei să folosești alt browser Chromium, încarcă extensia în acel browser și deschide `http://127.0.0.1:8000` în el (sau rulează `python run.py --no-browser`).

---

## Instalare și utilizare rapidă (Windows)

### Cerințe
- **Python 3.11+** instalat (cu opțiunea *Add Python to PATH* bifată la instalare).
- Un browser Chromium (**Brave**, **Chrome**, **Edge**, **Opera** sau **Vivaldi**).

### Pasul 1 — Configurează fișierele locale cu datele tale
1. Copiază `cfr.example.txt` și redenumește copia în **`cfr.txt`**.
2. Completează în `cfr.txt` ID-ul și CNP-ul tău (și opțional ale altor elevi/colegi):
   ```text
   # Eu | nume=Popescu | prenume=Ion | default=1
   1234567
   5080515123456
   # Coleg | nume=Ionescu | prenume=Maria
   7654321
   6090320123456
   ```
   *(Poți adăuga/edita pasageri și direct din interfața web după pornire.)*
3. *(Opțional)* Dacă vrei completare automată la autentificarea CFR (o singură încercare când sesiunea expiră), copiază `login.example.txt` în **`login.txt`** și completează emailul și parola contului tău CFR.

> **IMPORTANT:** Fișierele `cfr.txt`, `login.txt`, `regio.txt`, `transferoviar.txt` și folderul `data/` sunt strict locale și ignorate de `.gitignore`. **Nu le urca niciodată pe GitHub!**

### Pasul 2 — Încarcă extensia în browser
1. Deschide pagina de extensii a browserului tău (`brave://extensions`, `chrome://extensions` sau `edge://extensions`).
2. Activează **Mod dezvoltator** (*Developer mode*).
3. Apasă **Încărcați extensie despachetată** (*Load unpacked*).
4. Selectează folderul **`extension`** din acest proiect.

### Pasul 3 — Pornește aplicația
- **Metoda simplă (Windows):** dă dublu-click pe **`porneste.bat`**.
  - La prima rulare creează automat mediul virtual `.venv`, instalează dependențele din `requirements.txt` și deschide aplicația la `http://127.0.0.1:8000`.
  - Opțional, rulează o dată **`creeaza-scurtatura-desktop.bat`** pentru a crea o iconiță direct pe Desktop.
- **Metoda manuală (Windows / macOS / Linux):**
  ```bash
  python -m venv .venv
  # Windows:
  .venv\Scripts\activate
  # macOS / Linux:
  # source .venv/bin/activate

  pip install -r requirements.txt
  python run.py
  ```

---

## Structura proiectului — ce face fiecare fișier

### Fișiere din rădăcină

| Fișier | Rol |
| --- | --- |
| `porneste.bat` | Script Windows cu un singur dublu-click: creează mediul `.venv`, instalează dependențele la prima rulare și pornește `run.py`. |
| `creeaza-scurtatura-desktop.bat` | Creează o scurtătură `Bilete CFR Elevi.lnk` pe Desktop care lansează `porneste.bat`. |
| `run.py` | Launcher-ul Python: verifică dacă serverul rulează deja pe `127.0.0.1:8000`, pornește serverul FastAPI (`uvicorn`) și deschide automat browserul. Acceptă argumentele `--host`, `--port` și `--no-browser`. |
| `requirements.txt` | Dependențele necesare pentru rularea aplicației (`fastapi`, `uvicorn`, `tzdata`). |
| `requirements-dev.txt` | Dependențele suplimentare pentru rularea testelor automate (`pytest`, `httpx`, `quickjs`, `beautifulsoup4`). |
| `pyproject.toml` | Metadatele pachetului Python, dependențele și configurarea `pytest`. |
| `.gitignore` | Previne urcarea pe GitHub a datelor personale (`cfr.txt`, `login.txt`, `regio.txt`, `transferoviar.txt`), a datelor runtime (`data/`) și a fișierelor temporare (`.venv/`, `__pycache__/`, `.pytest_cache/`). |
| `cfr.example.txt` | Exemplu cu date fictive pentru structura fișierului `cfr.txt` (lista de elevi). |
| `login.example.txt` | Exemplu cu date fictive pentru structura fișierului `login.txt` (date opționale de autentificare CFR). |

### Backend Python — `app/`

| Fișier | Rol |
| --- | --- |
| `app/__init__.py` | Marchează directorul `app` ca pachet Python. |
| `app/main.py` | Aplicația principală **FastAPI**: expune API-ul local (gestionare pasageri, căutare stații/trenuri, parsare rapidă, coadă de comenzi pentru extensie, status fișiere și heartbeat extensie) și servește fișierele statice cu antete de securitate (CSP strict). |
| `app/config.py` | Configurarea centralizată a căilor proiectului (`cfr.txt`, `login.txt`, `data/`, `stations.json`, `static/`), adresei locale (`127.0.0.1:8000`) și fusului orar (`Europe/Bucharest`). |
| `app/beneficiaries.py` | Citește, validează (inclusiv validarea algoritmică a CNP-ului) și salvează atomic elevii din `cfr.txt`. Oferă mascarea ID-urilor și CNP-urilor înainte de afișarea în interfața web. |
| `app/secrets.py` | Verifică existența și integritatea fișierelor de configurare sensibilă (`cfr.txt`, `login.txt`, `regio.txt`, `transferoviar.txt`) fără a expune vreodată conținutul lor în UI sau loguri. |
| `app/security.py` | Generează automat secretele locale din `data/` (`app_secret.txt`, `bridge_token.txt`) și verifică originea + token-ul de punte pentru a proteja API-ul local împotriva cererilor neautorizate din alte site-uri. |
| `app/jobs.py` | Gestionează ciclul de viață al comenzilor (joburilor) trimise către extensie: creare, preluare (`claim`), actualizare pași și istoric, pauză pentru intervenția utilizatorului, finalizare și anulare. |
| `app/stations.py` | Încarcă stațiile feroviare din `app/data/stations.json`, normalizează diacriticele și prescurtările uzuale (ex. `rm sarat` → `Râmnicu Sărat`) și furnizează căutare rapidă/autocomplete. |
| `app/quick_input.py` | Interpretează comenzi rapide scrise liber (ex. `R 18401 Ramnicu Sarat Focsani maine`), extrăgând automat numărul trenului, operatorul, ruta și data. |
| `app/cfr_url.py` | Construiește URL-urile directe de căutare pentru site-ul `bilete.cfrcalatori.ro`. |
| `app/utils.py` | Funcții utilitare comune (normalizare text/diacritice, manipulare date și fus orar). |
| `app/data/stations.json` | Baza de date publică cu stațiile feroviare CFR din România. |

### Adaptoare operatori — `app/adapters/`

| Fișier | Rol |
| --- | --- |
| `app/adapters/__init__.py` | Registrul central al adaptoarelor de operatori feroviari. |
| `app/adapters/base.py` | Clasa de bază și regulile comune pe care le implementează fiecare operator. |
| `app/adapters/cfr.py` | Reguli, domenii, pași și mesaje de eroare pentru **CFR Călători** (implementat și activ). |
| `app/adapters/transferoviar.py` | Structură și reguli pregătite pentru suport viitor **Transferoviar Călători**. |
| `app/adapters/regio.py` | Structură și reguli pregătite pentru suport viitor **Regio Călători**. |

### Orar local SQLite — `app/timetable/`

| Fișier | Rol |
| --- | --- |
| `app/timetable/__init__.py` | Inițializarea modulului de orar. |
| `app/timetable/db.py` | Gestionează baza de date locală SQLite (`data/timetable.sqlite3`) pentru stocarea rutelor și trenurilor. |
| `app/timetable/service.py` | Logica de interogare și filtrare a trenurilor din orarul local. |

### Interfața web locală — `app/static/`

| Fișier | Rol |
| --- | --- |
| `app/static/index.html` | Structura paginii web: flux secvențial în 3 ecrane (*Pasageri* → *Călătorie* → *Recapitulare*), panou de comenzi active și indicatori de stare (fișiere și extensie). |
| `app/static/styles.css` | Stilizarea pe fundal negru (`#000000`) inspirată din *Apple Liquid Glass*, cu tranziții fluide și layout centrat responsive (PC și mobil). |
| `app/static/app.js` | Logica frontend: navigare între pași, CRUD pasageri, autocomplete stații, scurtături de dată, validări și sincronizare live cu comenzile trimise către extensie. |
| `app/static/favicon.svg` | Iconița SVG afișată în tabul browserului. |

### Extensia de browser — `extension/`

| Fișier | Rol |
| --- | --- |
| `extension/manifest.json` | Configurația **Manifest V3**: permisiuni minime (`storage`, `tabs`, `alarms`), domenii permise (`127.0.0.1:8000` și `bilete.cfrcalatori.ro`), service worker și content scripts. |
| `extension/background.js` | Service worker-ul extensiei: comunică cu serverul local, trimite heartbeat, preia comenzile noi și deschide/coordonează tabul CFR Călători. |
| `extension/content_local.js` | Rulează pe pagina locală `127.0.0.1:8000`: sincronizează token-ul local între aplicație și extensie și semnalează starea activă a extensiei. |
| `extension/popup.html` | Structura meniului popup care apare când apeși pe iconița extensiei din bara browserului. |
| `extension/popup.css` | Stilul popup-ului (consistent cu interfața *Liquid Glass*). |
| `extension/popup.js` | Logica popup-ului: afișează starea serverului local, progresul comenzii active și oferă acces rapid la interfața locală. |
| `extension/content/pure.js` | Funcții pure (testabile independent) pentru regulile CFR: identificarea clasei a 2-a (inclusiv `N&B`), verificarea strictă a prețului `0 Lei`, blocarea bifelor interzise (*Asistență PRM*) și recunoașterea câmpurilor ID/CNP. |
| `extension/content/core.js` | Infrastructura din pagina CFR: panoul de stare plutitor, pauzele interactive pentru utilizator (CAPTCHA, login, confirmare) și comunicarea cu `background.js`. |
| `extension/content/steps.js` | Implementarea fiecărui pas din fluxul de cumpărare CFR (selectare tren, clasă a 2-a, număr elevi, verificare preț `0 Lei`, autentificare, confirmare selecție, completare ID + CNP, oprire înainte de emitere). |
| `extension/content/cfr.js` | Controller-ul principal pe `bilete.cfrcalatori.ro`: detectează pasul curent din URL/DOM și execută handler-ul corespunzător din `steps.js`. |

### Teste automate — `tests/`

| Fișier | Rol |
| --- | --- |
| `tests/test_api_and_jobs.py` | Verifică endpoint-urile FastAPI și tranzițiile de stare ale comenzilor (joburilor). |
| `tests/test_beneficiaries.py` | Verifică parsarea, scrierea atomică, mascarea și validarea CNP-urilor din `cfr.txt`. |
| `tests/test_extension_safety.py` | Garantează prin teste statice și de comportament că extensia nu apasă butonul final de emitere și nu bifează *Asistență PRM*. |
| `tests/test_launcher.py` | Verifică `run.py`, scripturile `.bat`, fișierele exemplu și regulile din `.gitignore`. |
| `tests/test_pure_js.py` | Rulează codul JavaScript din `extension/content/pure.js` în engine-ul `quickjs` pentru a testa logica de preț, clase și bife. |
| `tests/test_quick_input_and_adapters.py` | Testează interpretarea comenzilor rapide și adaptoarele operatorilor. |
| `tests/test_secrets.py` | Verifică citirea fișierelor de secrete și absența valorilor reale din răspunsurile API. |
| `tests/test_timetable.py` | Testează baza de date SQLite și căutarea în orarul local. |
| `tests/test_ui_static.py` | Verifică fișierele statice UI, politica CSP și structura fluxului în 3 pași. |

---

## Rularea testelor

```bash
pip install -r requirements-dev.txt
pytest -v
```

---

## Confidențialitate și siguranță

- **100% local:** serverul ascultă exclusiv pe `127.0.0.1:8000`; datele tale personale nu părăsesc calculatorul decât atunci când completezi formularul oficial pe `https://bilete.cfrcalatori.ro`.
- **Zero emitere automată:** aplicația verifică prețul `0 Lei` și se oprește înainte de pasul ireversibil; confirmarea finală rămâne întotdeauna la tine.
- **Fără ocolire anti-bot:** dacă site-ul CFR afișează CAPTCHA sau cere autentificare manuală, extensia face pauză și așteaptă intervenția ta.
- **Atenție la încărcarea pe GitHub:** dacă încarci folderul prin drag-and-drop în browser (nu prin `git`), asigură-te că **nu incluzi** folderele locale `.venv/`, `data/`, `__pycache__/` și fișierele tale `cfr.txt` / `login.txt`.
