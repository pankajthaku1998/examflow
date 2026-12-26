# ExamFlow Pro v3.0 — Fresh Separate Pages + `api.js` + Google Sheets Backend

Clean, bug-fixed examination portal with **zero script URL or connecting banner inside your HTML files**.

## Files
```text
exam-portal/
├── api.js              ← PASTE your Google Apps Script /exec URL HERE (kept out of HTML!)
├── candidate.html      ← Clean candidate page (NO URL, NO connecting message, NO admin UI)
├── candidate.js        ← Candidate 2-step login & strict proctoring engine
├── admin.html          ← Private Admin / Invigilator page (NO URL inside HTML)
├── admin.js            ← Full Admin console (fixed modal, bulk import, shifts, series)
├── styles.css          ← Shared design system & print styles
├── gas/
│   ├── Code.gs         ← Hardened v3.0 Google Apps Script backend
│   └── appsscript.json ← Optional Apps Script manifest (Asia/Kolkata & OAuth scopes)
└── README.md
```

## What Was Fixed in v3.0
1. **Fixed `Cannot read properties of undefined (reading 'length')`**:
   - Hardened `gas/Code.gs` (`parseJson_`, `num_`, `ensureSetup_`) so no missing/empty/`"null"` Google Sheet cell or `NaN` value can return `undefined` or `null` instead of an array.
   - Added strict `asArray()` + `normalizeDashboard()` across both `candidate.js` and `admin.js`.
2. **Fixed modal closing automatically while editing Marks / Negative Marks**:
   - Disabled backdrop-click auto-close on all edit dialogs so selecting/dragging text inside Marks or Negative Marks inputs never closes the modal. Only explicit **`×`**, **`Cancel`**, or **`Save`** close the dialog.
   - Changed numeric inputs to `step="any"` (accepts any decimal like `0.25`, `0.33`, `0.5`, `1`, `4`) and disabled mouse-wheel accidental value changes.
3. **Moved Apps Script URL to `api.js` & removed connecting banner from Candidate page**:
   - `candidate.html` and `admin.html` contain **zero** script URLs.
   - `candidate.html` has **zero** *"Connecting to examination server…"* messages, status pills, or admin/marketing text.

## Setup (2 Minutes)
1. **Deploy [`gas/Code.gs`](gas/Code.gs)**:
   - Open your Google Sheet → **Extensions → Apps Script**.
   - Replace `Code.gs` with the full contents of [`gas/Code.gs`](gas/Code.gs) *(change `DEFAULT_ADMIN_PASS` on line 22 — default is `Admin@2026`)*.
   - Click **Deploy → New deployment → Web app**:
     - **Execute as**: `Me`
     - **Who has access**: **`Anyone`**
   - *(If updating an existing deployment, click **Deploy → Manage deployments → Edit → New version → Deploy** so the latest v3.0 code actually goes live!)*
   - Copy the generated `/exec` URL.
2. **Paste the URL into [`api.js`](api.js)** (line 11):
   ```js
   let SCRIPT_URL = 'https://script.google.com/macros/s/YOUR_DEPLOYED_ID/exec';
   ```
3. **Open the pages**:
   - For **Candidates**: copy `candidate.html`, `candidate.js`, `api.js`, `styles.css` to exam hall computers.
   - For **Admin / Invigilator**: open `admin.html` (with `admin.js`, `api.js`, `styles.css`) on the controller computer only.

> **Security Note:** Keeping the Apps Script URL inside `api.js` cleanly hides it from both HTML files and removes any visible connecting status. Because browsers must send requests to the endpoint, true security is enforced server-side inside `Code.gs` (admin tokens, salted SHA-256 password hash, PIN verification, and answer-key isolation).
