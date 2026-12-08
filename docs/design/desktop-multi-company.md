# Design Document: Multi-Company / Profile Switcher in Rechly Desktop

- **Status:** Implemented in feat/multi-company (v1) — see "Implementation status & deviations" below
- **Target product:** Rechly Desktop (`rechly_desktop`, Electron + vanilla HTML/CSS/JS + SQLite)
- **Requester:** Julian (Bechtle AG, IT Team Lead Finance Applications)
- **Related files inspected:** `src/singleInstance.ts`, `src/store.ts`, `src/databaseStore.ts`, `src/backupCrypto.ts`, `src/migration.ts`, `src/updater.ts`, `src/main.ts`

---

## Implementation status & deviations (feat/multi-company, v1)

Implemented: profile registry (`src/profileManager.ts`, schema as in §4.1 with
`id` equal to the folder suffix `prof-<hex>`), zero-move legacy bootstrap,
in-process hot swap (**Option A** — `src/store.ts` is now a delegating facade
over `ProfileManager.activeStore()`, `DatabaseStore.close()` checkpoints the
WAL, renderer reloads on switch), sidebar switcher + create/rename modals
(`ui/companies.js`/`ui/companies.css`), window title `Rechly Desktop —
<Firmenname>`, active-company pill in the PDF preview toolbar, per-company
backup filenames/titles, recovery-screen "Andere Firma öffnen", unit tests
(`tests/profileManager.test.cjs`) and an Electron E2E test
(`tests/companies.electron.cjs`, incl. screenshots in `docs/images/`).
IPC channels are `companies:list|active|create|rename|switch`.

Deviations from this design doc (owner decisions for v1):

1. **No delete in v1.** Create, rename, switch only (data-loss risk).
   TODO: design safe deletion later (typed confirmation, backup-first flow,
   never the root folder itself) — see §9, question 4.
2. **No parallel windows** ("In neuem Fenster öffnen") in v1. Single window,
   single-instance lock stays on the root userData folder.
3. **No "create from backup" option** in the new-company modal in v1. A new
   company starts empty; the existing per-company restore can import a
   `.rechly-backup` afterwards.
4. **AI/Ollama settings stay per company** (they already live in each vault);
   no shared-settings refactor. See §9, question 2.
5. **Wording:** user-facing German says "Firma / Firmen" ("Firma wechseln",
   "Neue Firma anlegen", "Firma umbenennen", "Aktive Firma"), formal "Sie"
   — not "Profil/Unternehmen" as sketched in §3. No i18n layer was added.
6. **Switching:** Option A as recommended in §4.2. Guards: hard refusal while
   a backup preview/export/restore or an Ollama pull is in flight;
   confirmation when a worklog timer runs (main) or an editor/modal is open
   (renderer). If the target vault fails to open, the current company stays
   active. `--user-data-dir` remains a single-company mode with no
   `profiles.json` written and the switcher replaced by a short note.
7. The Electron test file is named `companies.electron.cjs` (not
   `profiles.electron.cjs`), and color dots are assigned from a fixed palette
   instead of a picker in the create modal.

Open questions in §9 remain open (delete, parallel windows, shared AI
settings, all-companies backup).

## 1. Problem Statement & Interim Workaround Audit

Users who run multiple businesses (e.g., a GbR plus a sole proprietorship) or bookkeepers/advisors preparing invoices for several entities need strict separation of:
- GoBD sequential invoice numbering (`RE-YYYY-###`, `GS-YYYY-###`),
- company master data, tax numbers, bank accounts, and logos,
- clients, products, offers, expenses, projects, and encrypted backups.

### Audit of Today's `--user-data-dir` Workaround (Verified Against Code)

We audited the current codebase (`v1.6.8`) to confirm how `--user-data-dir="<path>"` behaves today:

| Subsystem | Inspected File | Verified Behaviour with `--user-data-dir` |
|---|---|---|
| **Single-instance lock** | `src/singleInstance.ts` (L6–11) | Reads `app.commandLine.getSwitchValue("user-data-dir")`, creates directory via `fs.mkdirSync(..., { recursive: true })`, calls `app.setPath("userData", profileOverride)` **before** `app.requestSingleInstanceLock()`. Because Electron scopes its single-instance lock per `userData` directory, two distinct profiles can run simultaneously without blocking each other, while two launches of the *same* profile still enforce single-instance safety. |
| **SQLite vault & recovery snapshots** | `src/store.ts` (L14), `src/databaseStore.ts` (L39–40) | `DatabaseStore` uses `app.getPath("userData")` exclusively (`rechly.sqlite`, `storage-location.json`, `recovery/daily-YYYY-MM-DD.sqlite`). **100% isolated per directory.** |
| **OS secret storage (`safeStorage`)** | `src/store.ts` (L14–23) | Encrypts cloud AI API keys via Electron `safeStorage` (macOS Keychain / Windows DPAPI / Linux libsecret) and stores the ciphertext inside each profile's own SQLite DB. Keys are therefore **isolated per profile** even though they share the OS user's keychain backend. |
| **Auto-updater** | `src/updater.ts` | Queries GitHub Releases and downloads installers to OS temp / opens the installer manually. **Profile-agnostic and safe.** |
| **Caveat (Data mix-up risk)** | `src/main.ts` | The window title currently says only `Rechly Desktop` — two open windows look identical unless the user checks the sidebar company name. Adding the active profile/company name to the window title is strongly recommended. |

### How to Use the Workaround Today (User Docs Snippet)

> **Mehrere Unternehmen schon heute nutzen (Übergangslösung)**
>
> Sie können Rechly Desktop bereits heute getrennt für mehrere Unternehmen starten, indem Sie für jede Firma eine eigene Verknüpfung mit dem Parameter `--user-data-dir` anlegen:
>
> - **Windows:** Kopieren Sie die Rechly-Desktop-Verknüpfung (z. B. *„Rechly – Firma A“* und *„Rechly – Firma B“*), öffnen Sie *Eigenschaften → Ziel* und ergänzen Sie am Ende:
>   ```text
>   "C:\...\Rechly Desktop.exe" --user-data-dir="C:\Rechly\FirmaA"
>   ```
> - **macOS (Terminal / Kurzbefehl):**
>   ```bash
>   open -n -a "Rechly Desktop" --args --user-data-dir="$HOME/Rechly/FirmaA"
>   ```
> - **Linux:**
>   ```bash
>   ./Rechly-Desktop.AppImage --user-data-dir="$HOME/.local/share/rechly-firma-a"
>   ```
>
> Jeder Ordner erhält eine vollständig getrennte SQLite-Datenbank (`rechly.sqlite`) inklusive eigener Rechnungsnummern, Kunden, Logos und lokaler Tagessicherungen. **Wichtig:** Erstellen Sie für jedes Profil eigene verschlüsselte `.rechly-backup`-Sicherungen.

---

## 2. User Stories

1. **Create & switch company profiles:** As a business owner running two legal entities, I want a *Unternehmen / Profil* switcher in the sidebar so I can switch between *Firma A* and *Firma B* in two clicks without managing OS shortcuts.
2. **Import existing single vault automatically:** As an existing Rechly Desktop user upgrading to the multi-company release, I want my existing data to become my default profile (*Profil 1* / my company name) automatically with zero data loss and zero manual migration.
3. **Never accidentally bill under the wrong company:** As an accountant managing 4 companies, I want the active profile name and a color badge visible in the sidebar, window title bar, and PDF preview banner so I cannot mix up clients or bank accounts.
4. **Per-profile backups:** As a user, I want `.rechly-backup` export and restore to operate strictly on the currently active profile and include the profile name in the default backup filename (`Rechly_Backup_FirmaA_2026-12-04.rechly-backup`).
5. **Safe deletion:** As a user, I want deleting an unused profile to require typing its exact name and optionally exporting a backup first, while preventing deletion of the last remaining profile.

---

## 3. UX Design (Screens, Flows & German Wording)

### 3.1 Sidebar Profile Switcher

Replace the static company header at the top of the sidebar with a compact **Profile Switcher button**:
- Shows: small color dot / logo thumbnail + active **Profile Name** (bold) + company legal form/city subtitle + chevron `▾`.
- Clicking opens a clean popover / modal **„Unternehmen & Profile wechseln“**:
  - List of all profiles with active indicator (`● Aktiv`), company name, last-used date, and quick *Umbenennen* / *Löschen* actions.
  - Primary action: **„+ Neues Unternehmen / Profil anlegen“**.
  - Optional secondary action (if parallel windows are enabled): *„In neuem Fenster öffnen“*.

### 3.2 New Profile Flow

1. User clicks **„+ Neues Unternehmen / Profil anlegen“**.
2. Modal asks for:
   - **Profilname** (e.g., *„Musterbau GmbH“*, required, 1–80 chars),
   - **Farbmarkierung** (6 subtle semantic swatches to distinguish profiles visually),
   - **Startoption:**
     - `Leer starten (Einrichtungsassistent öffnen)` (default), OR
     - `Aus verschlüsselter Sicherung (.rechly-backup) importieren`.
3. App creates the isolated profile directory, registers it in `profiles.json`, and switches to the new profile.

### 3.3 Anti-Mix-Up Guardrails

- **OS Window Title:** `Rechly Desktop — <Profilname>` (updated via `mainWindow.setTitle(...)` whenever profile or company name changes).
- **Sidebar Header Badge:** Colored left accent strip + profile name visible at all times.
- **PDF Preview Toolbar Banner:** Subtle pill in `.no-print` toolbar: `Aktives Profil: <Profilname>` so users double-check the sender before printing/exporting.
- **Backup Filenames:** Default save path includes sanitized profile slug (`Rechly_Backup_<profil>_YYYY-MM-DD.rechly-backup`).

---

## 4. Technical Architecture & Key Design Decisions

### 4.1 Directory Layout & Profile Registry

Preserve the default Electron `userData` directory as the **root workspace** so existing installations upgrade seamlessly:

```text
<defaultUserData>/
  rechly.sqlite                   # Legacy / default profile ("default") — NEVER moved destructively!
  storage-location.json           # Legacy / default profile pointer
  recovery/                       # Legacy / default profile snapshots
  profiles.json                   # NEW: atomic profile registry (schema v1)
  profiles/
    <profile-uuid-1>/
      rechly.sqlite               # Profile 2's completely isolated SQLite vault
      storage-location.json
      recovery/
    <profile-uuid-2>/
      ...
```

**Why keep the existing default profile in-place?**
Moving an existing user's `rechly.sqlite` on upgrade carries unnecessary filesystem/permission/antivirus risk (especially on Windows). Registering the existing root directory as `{ id: "default", path: ".", name: company.name || "Standardprofil" }` guarantees **100% zero-move backward compatibility** AND clean downgrade safety if a user rolls back to `v1.6.x`!

`profiles.json` schema (written atomically via `atomicWrite` in `src/backupCrypto.ts`):
```json
{
  "version": 1,
  "activeProfileId": "default",
  "profiles": [
    {
      "id": "default",
      "name": "Musterbau GmbH",
      "color": "#2563eb",
      "relativeDir": ".",
      "createdAt": "2026-12-04T15:00:00.000Z",
      "lastOpenedAt": "2026-12-04T15:30:00.000Z"
    },
    {
      "id": "prof-a1b2c3d4",
      "name": "Privatberatung Hauschild",
      "color": "#059669",
      "relativeDir": "profiles/prof-a1b2c3d4",
      "createdAt": "2026-12-04T15:10:00.000Z",
      "lastOpenedAt": "2026-12-04T15:10:00.000Z"
    }
  ]
}
```

### 4.2 Switching Strategy: Hot-Swap vs Relaunch

| Approach | Pros | Cons | Recommendation |
|---|---|---|---|
| **Option A: In-process vault swap (close SQLite → open target `DatabaseStore` → reset renderer state)** | Instant (< 150 ms), smooth macOS/Windows UX, no window flicker, works reliably with single-instance lock. | Must ensure *all* main-process caches, running timers, IPC state, and renderer globals (`currentStore`, `editingInvoiceId`, open modals, `Worklog`) reset cleanly. | **Recommended (Primary)** |
| **Option B: `app.relaunch({ args: ['--profile=' + id] })` + `app.exit(0)`** | Guaranteed clean process state. | Slow (1–2 s), jarring window close/reopen, tricky with macOS `.app` / Linux AppImage relaunch args. | Fallback / optional *"In neuem Fenster öffnen"* |

**Recommended implementation for Option A (Safe In-Process Switch):**
1. Guard against active unsaved editor state or active `runningTimer` (warn user: *„Es läuft noch ein Timer / es gibt ungespeicherte Änderungen — trotzdem wechseln?“*).
2. Refuse switch while a backup export/restore or Ollama pull is in flight.
3. Add `DatabaseStore.close()` (cleanly flushes WAL checkpoint and closes `better-sqlite3` handle).
4. Replace the active `DatabaseStore` instance in a `ProfileManager` service (`src/profileManager.ts`), initialize the target profile's `DatabaseStore`, update `profiles.json` (`activeProfileId`, `lastOpenedAt`), update `mainWindow.setTitle(...)`, and reload the renderer (`mainWindow.webContents.reload()`) — reloading the renderer guarantees **every** JS global (`currentStore`, `editingInvoiceId`, open modals, filters, `Worklog`, `Calendar`) starts completely clean with zero state leakage between companies!
5. **Explicit `--user-data-dir` override:** If the user launched with `--user-data-dir`, honor that directory directly and hide or scope the profile switcher to that directory so power users' existing shortcuts keep working unchanged.

### 4.3 Single-Instance & Parallel Windows

- **Default mode (in-process switching):** Single Electron instance holds the lock on `<defaultUserData>`. Only one profile is active at a time in the window — **lowest risk of data mix-up or accidental concurrent writes**.
- **Power-user parallel windows (optional Phase 2b):** If a user clicks *„In neuem Fenster öffnen“*, spawn a child process with `--user-data-dir="<defaultUserData>/profiles/<id>"` (or per-profile lock file `<profileDir>/.rechly.lock`) so Electron's per-dir lock still guarantees that the *same* profile can NEVER be opened twice simultaneously while allowing two *different* profiles side-by-side.

### 4.4 Encryption, Passphrases & Credentials

- **At rest:** Each profile has its own `rechly.sqlite` (`0600` permissions inside `0700` directory). Cloud AI API keys remain encrypted per-profile using Electron `safeStorage`.
- **Portable `.rechly-backup`:** Each profile exports and restores independently using the existing password-encrypted `.rechly-backup` format (`src/backupCrypto.ts`), so each company can have its own backup passphrase and archive schedule (critical for accountants handling distinct clients!).
- **GoBD numbering, settings, logo & templates:** All live inside `StoreData` in each profile's `rechly.sqlite`, so numbering counters (`RE-`, `GS-`), company logos, DIN 5008 intro texts, GLNs, clients, and templates are 100% isolated automatically.

### 4.5 Updater & Migrations

- **Auto-updater (`src/updater.ts`):** Installs one shared application binary; on launch after update, whichever profile is opened runs `DatabaseStore.initialize()` schema checks on its own SQLite file.
- **Data migrations (`src/migration.ts`, `src/databaseStore.ts`):** Every profile runs migrations lazily when opened; a corrupt database in Profile B fails closed inside Profile B and shows the recovery screen **with a „Anderes Profil öffnen“ escape hatch** so Profile A remains accessible!

---

## 5. Security & Privacy

- **Path traversal protection:** `relativeDir` in `profiles.json` must be validated strictly against `^(\.|profiles\/prof-[a-f0-9-]{8,64})$` and resolved path verified to stay strictly inside `<defaultUserData>` (no symlinks or `..` traversal).
- **No cross-profile leakage:** Renderer reload on switch clears all DOM, in-memory `currentStore`, search inputs, and preview modal buffers; `print-sheet-content` and `activePreviewInvoiceId` cannot leak from Profile A to Profile B.
- **Safe deletion:** Deleting a profile validates it is not the last remaining profile, closes its DB if open, removes only its validated subdirectory under `profiles/` (never `<defaultUserData>` itself — if `"default"` is deleted, move or archive `rechly.sqlite` safely to a trash/archive folder or disallow deleting `"default"` until migrated).
- **Non-commercial / Free:** No limit on the number of profiles, no "Pro" gating, fully offline and AGPL-3.0.

---

## 6. Test Plan

| Layer | Tests to Add |
|---|---|
| **Unit (`tests/profileManager.test.cjs`)** | First-run bootstrap wraps existing `rechly.sqlite` as `"default"` without moving bytes; create/rename/switch/delete profiles; path-traversal rejection in `profiles.json`; refuses deleting last profile; atomic write recovery. |
| **Storage (`tests/store.test.cjs`)** | `DatabaseStore.close()` cleanly checkpoints WAL and allows reopening a second `DatabaseStore` in the same process with zero cross-contamination of invoices/counters/keys. |
| **Backup (`tests/migration.test.cjs`)** | Exporting backup from Profile A and restoring into Profile B isolates data completely and preserves Profile A untouched. |
| **Electron UI (`tests/profiles.electron.cjs`)** | Create Profile 2 in UI, add an invoice (`RE-2026-001`), switch back to Profile 1, assert Profile 1 still has its own invoices/company name and window title matches active profile; verify zero `pageerror`s and zero leaked DOM state. |
| **Workaround regression (`tests/singleInstance.electron.cjs`)** | Launch two instances with distinct `--user-data-dir` flags and confirm both initialize independent SQLite vaults cleanly. |

---

## 7. Step-by-Step Implementation Plan & Size Estimates

| Step | Work Package | Estimate |
|---|---|---|
| 1 | Add `DatabaseStore.close()` and `ProfileManager` (`src/profileManager.ts`) managing `profiles.json`, safe path validation, legacy `"default"` auto-registration, create/rename/delete/switch. | 1.5 days |
| 2 | Refactor `src/store.ts` and `src/main.ts` to delegate through `ProfileManager.activeStore()`, expose IPC channels (`profiles:list`, `profiles:create`, `profiles:switch`, `profiles:rename`, `profiles:delete`), update `mainWindow.setTitle()`, and reload renderer on switch. | 1.5 days |
| 3 | Add Sidebar Profile Switcher popover, "Neues Unternehmen" modal (empty vs `.rechly-backup` import), delete confirmation modal, and active-profile badge in PDF preview toolbar (`ui/app.js`, `ui/app.css`). | 1.5 days |
| 4 | Enhance `ui/recovery.html` with *"Anderes Profil wählen"* escape hatch if one profile's SQLite file is corrupt, and prefix `.rechly-backup` export filenames with the active profile slug. | 0.5 day |
| 5 | Write unit tests (`profileManager.test.cjs`) and Electron E2E test (`profiles.electron.cjs`), plus user documentation in `docs/STORAGE.md`. | 1.0 day |
| **Total** | | **~6 days (L)** |

---

## 8. Risks & Mitigations

- **Risk: Accidental invoicing in the wrong profile.**
  - *Mitigation:* Prominent color-coded profile pill in sidebar, OS window title (`Rechly Desktop — <Name>`), and non-printing preview banner before PDF/XRechnung export.
- **Risk: Deleting `"default"` profile residing in `<defaultUserData>` root.**
  - *Mitigation:* Either disallow deleting `"default"` (allow renaming/clearing only), or cleanly delete only `rechly.sqlite` + `storage-location.json` + `recovery/` while keeping `profiles.json` and `profiles/` intact.
- **Risk: Running worklog timer or background Ollama model pull during profile switch.**
  - *Mitigation:* Check `runningTimer` and in-flight pull/backup locks before switching; prompt user or defer switch until safe.
- **Risk: Windows file locking (`EBUSY`) when deleting a just-closed profile directory.**
  - *Mitigation:* Always switch away and call `db.close()` before `fs.rmSync`, with a brief retry loop on `EBUSY`.

---

## 9. Open Questions for the Owner

1. **Parallel windows vs single window:** Is single-window switching sufficient for v1, or should *"In neuem Fenster öffnen"* (opening two companies side-by-side) be part of the first release?
2. **Shared AI / Ollama settings vs per-profile:** Should Ollama host/model selection be shared globally across all profiles (so users don't reconfigure Ollama per company), while keeping cloud API keys and company data per-profile?
3. **Profile backup scope:** Should there also be a one-click *"Alle Profile sichern"* ZIP/bundle later, or is strictly per-profile `.rechly-backup` preferred (cleaner for accountants separating client data)?
4. **Deleting the original `"default"` profile:** Prefer allowing deletion of `"default"` (removing only its SQLite files) or keeping `"default"` permanent (renameable) while custom profiles can be deleted?
