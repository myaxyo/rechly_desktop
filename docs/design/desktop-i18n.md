# Design Document: Desktop English Documents & Multi-Language UI (DE / EN)

- **Status:** Plan only (Phase 2 — no feature code in this PR)
- **Target product:** Rechly Desktop (`rechly_desktop`, Electron + vanilla HTML/CSS/JS + SQLite)
- **Requester:** Oliver (SPRACHENWERFT GmbH, Hamburg)
- **Related architecture:** `docs/PRODUCT_RULE.md` (no React/Next.js in desktop; mirror pure domain helpers and catalogs from `rechly_web`)

---

## 1. Problem Statement & Scope Split

German freelancers and small agencies increasingly bill international clients in English while operating their accounting in German. Today Rechly Desktop is German-only across both:
1. **Generated customer documents** (`PRINT_LABELS`, DIN 5008 / Modern / Minimal HTML templates, PDFs, ZUGFeRD visual layer, § 19 UStG notices, date & number formatting), and
2. **Application UI chrome** (~6,700 lines across `ui/app.js`, `ui/worklog.js`, `ui/storage.js`, `ui/business.js`, `ui/compliance.js`, `ui/calendar.js`, `ui/index.html`, `ui/recovery.html`, plus main-process menus/errors in `src/main.ts` and `src/invoiceValidation.ts`).

### Recommended Two-Stage Split

The reporter's request specifically asked for English offers and invoices (*„Oberfläche bei Angeboten und auch Rechnungen in englischer Sprache“*). Separating **Document Language** from **App UI Language** delivers immediate business value with minimal risk:

| Phase | Scope | User Value | Effort |
|---|---|---|---|
| **Phase A (Ship first — v1.7.x)** | **Per-document language (`de` \| `en`)** for Invoices, Credit Notes & Offers (PDF / Print / ZUGFeRD visual PDF), with per-client default language & per-document override. | Users immediately send clean English invoices & quotes to international clients while keeping the familiar German workspace. | **S–M** (~2–3 days) |
| **Phase B (Follow-up — v1.8.x)** | **Full App UI language (`de` \| `en`)** with vanilla JS key catalog `ui/i18n/{de,en}.js`, `t(key, params)`, DOM attribute binding, menu localization, and key-parity CI tests. | English-speaking users can operate the entire desktop app in English without introducing React. | **L** (~5–7 days) |

> **Important e-invoice note:** UN/CEFACT CII D16B XML (XRechnung 3.0 / ZUGFeRD 2.3) is structurally **language-neutral** (semantic codes `380`, `381`, `EUR`, `HUR`, `VAT`, `S`/`E`/`Z`). Only free-text elements (`ExemptionReason`, `Description`, `Name`, `Reason`) carry human prose. In Phase A, English § 19 UStG exemption text (*"No VAT charged according to § 19 UStG (German small business regulation)."*) can optionally be used when `document_language === "en"`, while keeping all CII codes unchanged.

---

## 2. User Stories

1. **International client default (Phase A):** As a German freelancer with UK/US clients, I want to set a default document language (*Deutsch* / *Englisch*) on a client record so every new offer or invoice for that client automatically renders in English.
2. **Per-document override (Phase A):** As a user, I want to switch a single offer or invoice between *Deutsch* and *Englisch* directly in the editor (and preview it immediately) without changing the client's default.
3. **Zero mixed-language leakage (Phase A):** As a sender, I want every label on an English PDF—headings, column headers, dates, numbers, VAT/small-business notes, payment instructions, credit note titles, prepayment labels, and footer headings—to be consistently English, with no leftover German words like *„Zahlungsbedingungen“* or *„Leistungszeitraum“*.
4. **Full English UI (Phase B):** As an English-speaking freelancer working in Germany, I want to toggle the Rechly Desktop interface between *Deutsch* and *English* in *Einstellungen* (and during onboarding) so navigation, forms, validation messages, and dialogs match my preferred language.

---

## 3. UX Design (Screens, Flows & German Wording)

### Phase A: Document Language

- **Company Settings (*Einstellungen → Rechnungs-Design & Druckvorlage*):**
  - Dropdown: **Standard-Dokumentsprache** (`Deutsch (DE)` / `Englisch (EN)`), default `Deutsch (DE)`.
  - Default intro texts card extended with an optional English tab or secondary fields (`intro_text_invoice_en`, `intro_text_offer_en`) with English presets (*"We"* / *"I"* / *"No intro text"*).
- **Client Modal (*Kunde anlegen / bearbeiten*):**
  - Dropdown: **Dokumentsprache (optional)** with options:
    - `Firmenstandard verwenden` (unset / `undefined`)
    - `Deutsch` (`de`)
    - `Englisch` (`en`)
- **Invoice & Offer Editor:**
  - Compact dropdown in the header grid next to Status: **Dokumentsprache** (`Deutsch` / `Englisch`), auto-initialized via precedence: `doc.language ?? client.language ?? company.default_document_language ?? "de"`.
  - Changing the client updates the language dropdown *only* if the user has not manually overridden it on a new draft.
  - When switching language on an unedited default `intro_text` or `payment_terms`, offer a non-destructive hint or auto-switch only if the field still equals the previous language's built-in default (never overwrite custom user text!).
- **Print / PDF Preview:**
  - All three templates (*DIN 5008 Klassisch*, *Modern*, *Minimal*) read from `DOCUMENT_STRINGS[docLang]`:
    - Titles: `Invoice` / `Quote` / `Credit Note`
    - Meta: `Invoice No.`, `Invoice Date`, `Service Period`, `Due Date`, `Order Ref.`, `Project`, `Contract No.`, `Reference`, `Customer VAT ID`
    - Table headers: `Item`, `Description`, `Qty`, `Unit Price`, `Net Total`
    - Totals: `Subtotal (Net)`, `VAT`, `Total Due`, `Less Prepayments`, `Balance Due`, `Credit Note Total`
    - § 19 UStG notice (EN): `No VAT is charged pursuant to § 19 UStG (German small business regulation).`
    - Payment instructions (EN): `Payment terms:` / `Please transfer the amount due referencing invoice number ...`
    - GiroCode caption (EN): `Pay easily with your banking app — scan the GiroCode and verify the transfer details.`
    - Footer column headings (EN): `Tax & Company Details`, `Bank Details`

### Phase B: Full App UI Language

- **Settings (*Einstellungen → Sprache / Language*):**
  - Selector: **Oberflächensprache / App Language** (`Deutsch` / `English`), persisted in `company.ui_language` (or a top-level `preferences.ui_language` key in `StoreData`).
  - Instant re-render of the current view + IPC call `app:setLanguage(lang)` to rebuild the Electron native application menu (`buildAppMenu` in `src/main.ts`).
- **Onboarding Step 1:** Compact DE / EN pill in the top corner so English users can complete first-run setup in English.

---

## 4. Architecture & i18n Strategy for Vanilla JS

Per `docs/PRODUCT_RULE.md`, desktop must stay vanilla HTML/CSS/JS (no React, no heavy bundler dependency).

### 4.1 Catalog Structure & `t(key, params)`

```text
ui/i18n/
  de.js          # window.RECHLY_I18N.de = { ... } (plus module.exports for Node unit tests)
  en.js          # window.RECHLY_I18N.en = { ... } (plus module.exports for Node unit tests)
  i18n.js        # t(key, params), setLocale(lang), formatCurrency(n, lang), formatDate(iso, lang), formatPlural(...)
src/documentStrings.ts   # Pure TS catalog for Phase A document/PDF labels & EN/DE presets
```

- **Dual-runtime loading:** Each catalog file uses the same UMD-lite pattern already used by `ui/decimal.js`:
  ```js
  if (typeof window !== "undefined") { window.RECHLY_I18N = window.RECHLY_I18N || {}; window.RECHLY_I18N.de = DE; }
  if (typeof module !== "undefined") module.exports = DE;
  ```
  This allows `ui/index.html` to load `<script src="i18n/de.js">` directly with zero build step while Node unit tests (`tests/i18n-keys.test.cjs`) `require("../ui/i18n/de.js")` directly!
- **Lookup & interpolation:**
  - `t("invoices.status.paid")` returns the localized string, falling back to `de` in production and throwing/logging in test mode if a key is missing.
  - Named parameter substitution: `t("invoices.count", { shown: 5, total: 12 })` replaces `{shown}` and `{total}` — **crucially, `t()` returns plain text**, and HTML callers MUST wrap output with `esc(t(...))` (or provide a dedicated `tHtml()` that escapes interpolated parameter values while keeping trusted static markup out of translations).
- **Sharing catalogs with `rechly_web/src/i18n`:**
  - **Recommendation:** Do **not** couple the two repositories via git submodules or npm workspaces (per `docs/PRODUCT_RULE.md`, desktop stays self-contained). Instead, mirror the same dot-separated key namespaces (`nav.*`, `invoices.*`, `clients.*`, `offers.*`, `settings.*`, `einvoice.*`) from `rechly_web/src/i18n/{de,en}.ts` and add a lightweight parity test (`tests/i18n-keys.test.cjs`) modeled directly on `rechly_web/tests/i18n-keys.test.ts` that asserts:
    1. `Object.keys(de)` and `Object.keys(en)` match 1:1 (no missing or extra keys),
    2. Every `{placeholder}` token in `de[k]` appears identically in `en[k]`,
    3. No empty string values except explicitly allowlisted keys.

### 4.2 Pluralisation, Currency & Date Formatting

- **Pluralisation:** Avoid brittle string concatenation (`Position(en)`). Use explicit `_one` / `_other` keys with `Intl.PluralRules(locale)` inside a small helper `tp(baseKey, count, params)` (German and English share identical cardinal categories `one` and `other`).
- **Currency & Numbers:**
  - Use `Intl.NumberFormat(lang === "en" ? "en-GB" : "de-DE", { style: "currency", currency: "EUR" })` for UI/document currency formatting (`1.234,56 €` in DE vs `€1,234.56` or `1,234.56 €` in EN — recommend `en-IE` or `en-GB` with `EUR` so decimal separator is `.` and thousands separator is `,`).
  - **Decimal input parsing (`ui/decimal.js`):** Already accepts both `1.234,56` and `1,234.56` — no breaking change needed!
- **Dates:**
  - DE documents: `DD.MM.YYYY` (`04.12.2026`).
  - EN documents: `YYYY-MM-DD` (ISO, unambiguous internationally) or `04 Dec 2026` (`Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" })`). Recommend `04 Dec 2026` or `YYYY-MM-DD` (avoid ambiguous `MM/DD/YYYY`!).
- **Unit of Measure (`Stunde`, `Stück`, `Pauschal`, `Tag`, `Monat`):**
  - Keep stored canonical German values (or map display labels via a small `UNIT_LABELS[lang]` table: `Stunde -> Hour`, `Tag -> Day`, `Stück -> Piece`, `Pauschal -> Flat rate`, `Monat -> Month`), leaving custom user-entered unit strings verbatim so nothing breaks in `src/eRechnung.ts`'s `UNIT_CODES` lookup!

### 4.3 Preventing Mixed-Language Strings

1. **No partial sentence assembly:** Translate whole phrases with placeholders (`"Payment due within {days} days"`), never concatenate translated fragments with hard-coded German words.
2. **Document vs UI locale separation:** `previewDocument` and all 3 template functions accept an explicit `docLang` parameter (`de` | `en`) and NEVER read the global UI locale. A German UI user generating an English invoice gets 100% English output, and vice versa.
3. **Static DOM audit test:** Add a unit test rendering an English invoice across Classic, Modern, and Minimal templates and asserting a denylist of German template words (`Rechnungsdatum`, `Zahlbar bis`, `Gesamtbetrag`, `Umsatzsteuer`, `Bankverbindung`, `Sehr geehrte`, `Leistungszeitraum`) do NOT appear in the rendered HTML!
4. **Extraction strategy for Phase B (`ui/app.js` 5,370 lines):** Extract view by view in small PRs (not one giant rewrite):
   - PR 1: Static `ui/index.html` (`data-i18n` attributes hydrated on init) + sidebar/navigation + `src/main.ts` native menu.
   - PR 2: Dashboard, Invoices, Offers, Clients, Products, Expenses views.
   - PR 3: Settings, Onboarding, Migration Wizard, Worklog/Calendar/Business modules (`ui/worklog.js`, `ui/business.js`, `ui/calendar.js`, `ui/storage.js`).
   - PR 4: Main-process validation errors (code-based or localized via current `ui_language` in main process).

---

## 5. Data Model, Storage & Migration Compatibility

### New Optional Fields (`src/types.ts`)

```ts
export type SupportedLanguage = "de" | "en";

// Company
default_document_language?: SupportedLanguage; // default "de"
ui_language?: SupportedLanguage;               // Phase B, default "de"
intro_text_invoice_en?: string;                // Phase A, max 1000 chars
intro_text_offer_en?: string;                  // Phase A, max 1000 chars

// Client
language?: SupportedLanguage;                  // optional per-client default

// Invoice & Offer & InvoiceTemplate
language?: SupportedLanguage;                  // optional per-document override
```

### Backward Compatibility

- **Existing SQLite vaults (`rechly.sqlite`):** All fields live in the existing JSON payloads validated by `src/storageValidation.ts`. Missing fields default to `"de"` -> **zero schema migration required** and 100% byte-identical output for existing German documents.
- **Encrypted `.rechly-backup` & JSON `RechlyBackupBundle` (`src/migration.ts`):** Export/import new optional fields cleanly; older backups without `language` import unchanged as `"de"`.
- **Web parity:** `rechly_web` ignores unknown optional fields in backup import; when web adds per-document language, field name `language: "de" | "en"` aligns directly.

---

## 6. Security & Privacy

- All translation lookups run 100% offline from bundled JS files — zero external translation APIs, zero network calls.
- User-entered text (client names, item descriptions, custom intro texts, references) continues to pass through `esc()` / `escapeXml()` regardless of language; `t()` never injects unescaped user parameters as raw HTML.
- `storageValidation.ts` restricts `language` / `ui_language` / `default_document_language` strictly to `"de" | "en"`.

---

## 7. Test Plan

| Layer | Tests to Add |
|---|---|
| **Unit (`tests/documentStrings.test.cjs`)** | Key parity between `de` and `en` document catalogs; placeholder parity; date/currency/unit formatting in DE & EN; fallback precedence (`doc > client > company > "de"`). |
| **Unit (`tests/i18n-keys.test.cjs`, Phase B)** | Strict 1:1 key and `{param}` parity between `ui/i18n/de.js` and `ui/i18n/en.js`; `t()` fallback & plural rules. |
| **Storage & Backup (`tests/migration.test.cjs`)** | Validation rejects invalid locale codes (e.g. `"fr"` or injection strings); backup export/import round-trips `language` fields; legacy backups default to `"de"`. |
| **E-Invoice (`tests/eRechnung.test.cjs` + KoSIT)** | English § 19 exemption reason & unit codes still validate in CII D16B XSD and KoSIT 1.6.3 (`valid="true"`, `ACCEPTABLE`). |
| **Electron UI (`tests/i18n.electron.cjs`)** | Create an English invoice & English offer; assert all 3 templates render English labels and contain zero German denylist words; verify PDF export succeeds. (Phase B: toggle UI language DE ↔ EN and verify sidebar/form labels update with zero `pageerror`s.) |

---

## 8. Step-by-Step Implementation Plan & Size Estimates

| Step | Work Package | Estimate | Release Target |
|---|---|---|---|
| 1 | Add `language` / `default_document_language` / EN intro fields to `src/types.ts`, `src/storageValidation.ts`, `src/invoiceValidation.ts`, `src/migration.ts`. | 0.5 day | v1.7.0 (Phase A) |
| 2 | Create `src/documentStrings.ts` & mirrored `ui/i18n/documentStrings.js` (DE/EN labels, presets, date/money/unit helpers) and wire into Classic/Modern/Minimal templates + `previewDocument`. | 1.0 day | v1.7.0 (Phase A) |
| 3 | Add document language selectors in Settings, Client Modal, and Invoice/Offer Editor (with smart non-destructive default switching) + unit/Electron/KoSIT tests. | 1.0 day | v1.7.0 (Phase A) |
| 4 | Create `ui/i18n/{de,en,i18n}.js`, `tests/i18n-keys.test.cjs`, and localize `ui/index.html` + main menu + Settings toggle. | 1.5 days | v1.8.0 (Phase B) |
| 5 | Extract inline German strings from `ui/app.js` core views (Dashboard, Invoices, Offers, Clients, Products, Expenses, Settings, Onboarding). | 2.5 days | v1.8.0 (Phase B) |
| 6 | Extract inline strings from auxiliary UI modules (`ui/worklog.js`, `ui/business.js`, `ui/calendar.js`, `ui/storage.js`, `ui/compliance.js`) and localize main-process error messages. | 2.0 days | v1.8.0 (Phase B) |

---

## 9. Risks & Mitigations

- **Risk: Mixed German/English on English invoices** (e.g., German default `payment_terms_default` stored on company).
  - *Mitigation:* Store optional `payment_terms_default_en` (or auto-suggest English default *"Payable within 14 days without deduction."* when switching a brand-new invoice to English), plus automated denylist assertions in Electron tests.
- **Risk: Regression in existing Electron tests asserting German labels** (`tests/parity.electron.cjs`, `tests/core.electron.cjs`, `tests/business.electron.cjs`).
  - *Mitigation:* Default remains `"de"` everywhere; Phase B tests explicitly test both `"de"` and `"en"`.
- **Risk: Drift between `ui/app.js` and `src/` string copies.**
  - *Mitigation:* Keep pure document catalogs in a single UMD-compatible JS module (like `ui/decimal.js`) loadable by both `src/` (via `require`) and `ui/index.html` (via `<script>`).

---

## 10. Open Questions for the Owner

1. **Date format on English documents:** Do you prefer ISO `2026-12-04` or British business format `04 Dec 2026` (avoiding US `12/04/2026` ambiguity)?
2. **Currency placement on English documents:** Keep `1,234.56 €` (European style with dot decimals) or `€1,234.56` (`en-IE`/`en-GB`)?
3. **English § 19 UStG small-business note:** Should English invoices display both English and the German statutory reference (*"No VAT charged pursuant to § 19 UStG (German small business regulation)."*)?
4. **Release cadence:** Ship Phase A (English offers & invoices) immediately in the next minor release, and schedule Phase B (full English desktop UI) after validating demand?
