# Storage, backups and recovery

## What changed

Rechly 1.2 replaces the active whole-file JSON vault with SQLite (`rechly.sqlite`). Separate tables hold invoices, customers, products, offers, expenses, projects, tasks, documents, calendar events and time entries. Each row retains a JSON payload so historical optional fields remain compatible. Settings are stored separately. The UI currently loads a snapshot into memory; this is not yet a server-scale query/reporting architecture.

SQLite uses WAL journaling and `synchronous=FULL`. Multi-record changes, including time-to-invoice creation, commit atomically. Only changed rows are written. Validation and failed SQL commits leave both the active snapshot and stored data unchanged. A single-instance lock prevents two app processes from editing the same profile. On opening the database, Rechly checks its schema version, SQLite integrity and stored data shapes. Duplicate IDs, invalid types, dangerous object keys and broken customer/project/time links are rejected.

SQLite is a reliability improvement, **not database encryption**, an immutable audit trail or a GoBD certification. Someone with access to the unlocked OS account can read business data. Use FileVault on Mac or BitLocker/device encryption on Windows, a strong login password and a separate backup location. SQLite's `-wal` and `-shm` files are managed by SQLite; do not delete them or copy only the main database while the app is running.

## Existing JSON data

At first launch without a SQLite database, Rechly validates `rechly_vault.json`, builds a temporary database, checks the resulting records and then promotes it to the active database. It preserves record IDs and ordering. A failed migration leaves the JSON untouched and shows the recovery screen. It does not overwrite an unreadable vault with sample data.

The original `rechly_vault.json` and any `rechly_vault.backup.json` remain in the profile directory. They are no longer the active store, but they still contain plaintext business data and may contain old plaintext API keys. Settings calls attention to these retained files. After checking the migrated records and successfully exporting and testing a new encrypted backup, remove obsolete plaintext copies using your OS file manager according to your retention requirements. Rechly does not silently delete the only legacy copy.

Old versions continue to read the old JSON; they cannot read the SQLite database or the new encrypted backup format. Do not switch back to an older app and expect new data to appear there.

## API keys

New persisted OpenAI/Anthropic keys are encrypted through Electron `safeStorage` (Windows DPAPI or macOS Keychain; a supported secret service on Linux). The plaintext key is available in the running app for authorized API requests. If secure storage is unavailable or Linux falls back to `basic_text`, saving a nonempty key fails instead of writing plaintext. Unlock or configure the OS credential service and retry; local Ollama does not need these keys.

Portable backups omit API keys. Re-enter them on the destination computer. Local SQLite snapshots retain OS-protected key ciphertext and are intended for recovery on the same OS account. They may not open on another computer/account with different credential storage. Prefer portable encrypted backups for transfers.

## Create and verify a portable backup

1. Open **Einstellungen & KI → Lokale Daten & Sicherungen**.
2. Choose **Tresor-Backup exportieren** and enter a password of at least 12 characters twice. A long unique passphrase is recommended.
3. Save the `.rechly-backup` file to a separate drive or another location you control. Rechly does not upload it.
4. Use a separate demo profile to test restoring it before depending on it as your only backup. Store the password in your password manager.

Format version 1 uses a binary header, random 16-byte salt, random 12-byte nonce, AES-256-GCM with a 16-byte authentication tag, and scrypt (`N=131072`, `r=8`, `p=1`, 32-byte key). Each export has a new salt and nonce. The format header is authenticated. KDF parameters are fixed rather than accepted from the file. The exported snapshot excludes API keys. No plaintext export is exposed in the UI. Exports use a temporary file, fsync and rename, with owner-only permissions where supported. Imports and exports are limited to 64 MiB.

Rechly cannot recover a forgotten password. Password protection helps if a backup is copied or stolen; it does not protect against malware running as you on an unlocked computer.

## Restore

Choose a backup, enter its password when requested, and click **Sicherung prüfen**. Rechly validates and previews the company and record counts. Nothing changes until you click **Daten ersetzen und wiederherstellen**. Restore replaces the entire dataset, including settings and a saved running timer; review elapsed timer duration afterwards. It does not merge databases. Legacy JSON and local `.sqlite` recovery snapshots are also accepted.

A wrong password, modified encrypted payload or malformed data leaves the current database unchanged. A successful restore first creates a local snapshot of the current database, then commits the replacement transaction. If the protective snapshot cannot be created, restore stops.

Local snapshots live in the profile's `recovery/` directory: up to seven daily snapshots (created when the app starts with existing data on a new UTC date) and three pre-restore snapshots. They are unencrypted business-data copies on the same disk and cannot protect against loss of that disk. Snapshot creation failures appear in Settings. Use the file picker to select a `.sqlite` snapshot for rollback.

### Second folder for the snapshots

Under **Einstellungen & KI → Lokale Daten & Sicherungen → Zweiter Ordner für Rücksicherungen** you can choose a folder, for example on a network drive or in a cloud folder. Rechly then also copies every local snapshot there and keeps the same number of copies: seven daily and three pre-restore ones.

- The live database stays where it is. Only finished snapshots are copied, each to a temporary file that is renamed when it is complete.
- Inside the chosen folder Rechly creates its own folder `Rechly-Kopien-<id>`, so several companies or computers can share one place. It only ever removes snapshot files that it named itself.
- Copying runs in the background. If the folder is not reachable, saving goes on as usual. Settings shows the last successful copy and the failure, and Rechly catches up at the next start or with the next snapshot. A missing folder is not created again, so copies do not end up on the local disk while the drive is not connected.
- **The copies are not encrypted.** Anyone who can open the folder can read the business data. Use a `.rechly-backup` export where that matters.
- The choice belongs to one company on one computer. It is stored in `snapshot-copies.json` next to the database and is not part of a backup. Switching the copies off, or deleting the company, leaves the existing copies in place.

To go back to such a copy, pick the `.sqlite` file in the restore dialog.

## Damaged database or locked credential service

Rechly shows a recovery screen with the error and active path. If the problem is disk space, permissions or a locked keychain, fix that and restart first. It does not substitute sample data.

If you restore a valid backup from the recovery screen, Rechly creates `rechly-recovered-<id>.sqlite` and atomically updates the small `storage-location.json` pointer created when the database was initialized. The original database and any journal sidecars remain untouched for repair. The pointer contains only the local database filename, no business records or keys. Restart the app after successful recovery. Retained damaged files are not automatically deleted.

A newer database schema is rejected rather than downgraded. A missing database selected by the recovery pointer is also treated as an error. For manual repair or forensic work, preserve the entire profile directory before changing files.

## Multiple companies (Firmen)

One installation can manage several companies, each with a **fully separate data folder**: its own SQLite vault, company master data and tax numbers, logo, clients, products, offers, invoices, credit notes, expenses, worklog, calendar, number ranges, recovery snapshots and settings (including per-company AI/Ollama settings). Data never mixes between companies, and there is no limit on the number of companies.

Layout below the app's data folder (`userData`):

```text
<userData>/
  rechly.sqlite            # Company 1 ("default") — your existing data, never moved
  storage-location.json    # Company 1 database pointer
  recovery/                # Company 1 local snapshots
  snapshot-copies.json     # Company 1 second folder (only when one was chosen)
  profiles.json            # Company registry (names, active company, folders)
  profiles/
    prof-<hex>/            # Company 2, 3, … each with their own files above
      rechly.sqlite
      storage-location.json
      recovery/
```

Upgrading is zero-move: on first launch your existing folder becomes company 1 (`"default"`, folder `"."`), named after your company master data or "Meine Firma". No data file is moved, copied or rewritten, and downgrading to the previous version still opens company 1. If `profiles.json` is damaged or manipulated, Rechly keeps a copy (`profiles.json.corrupt-<timestamp>`) and falls back to company 1 without touching any data.

Use the company switcher at the top of the sidebar ("Aktive Firma") to create a new empty company, rename a company, or switch. The OS window title always shows `Rechly Desktop — <company name>`. Switching is refused while a backup/restore or a model download runs, and Rechly asks first if a worklog timer is running or an editor is open. Companies other than the first can be deleted from the same list (see below).

Backups stay per company: export and restore always act on the active company only, the dialogs name it ("Sicherung der Firma „…“"), and the default filename contains a slug, e.g. `Rechly_Backup_Musterfirma_GmbH_2026-12-08.rechly-backup`. Restoring never writes into another company's folder. Create a separate encrypted backup for each company.

Starting with an explicit `--user-data-dir` keeps working exactly as before: that folder is then the only company, no `profiles.json` is written, and the switcher shows a short note that switching is disabled there.

### Deleting a company

**Firma löschen** in the company list removes a company's whole data folder (database, logo, local snapshots). Safeguards:

- The dialog shows how many invoices, quotes, clients and expenses the company holds, and the delete button stays disabled until the exact company name is typed.
- Before anything is removed, Rechly writes a verified, unencrypted SQLite snapshot to `<userData>/deleted-companies/<company-slug>_<timestamp>.sqlite` (outside the company folder; if the database cannot be opened, the raw folder is copied instead). If this copy cannot be written, nothing is deleted. The file can be chosen in the restore dialog of any company; delete it manually when the data should disappear for good.
- The first company (the one in the main data folder, `"default"`) and the last remaining company cannot be deleted.
- Deleting the active company first opens another one (the most recently used) and reloads the window; the deleted company is removed from `profiles.json` before its folder is deleted, so the registry never points at a half-deleted folder.
- Refused while a backup/restore or a model download runs, and in `--user-data-dir` mode.

### Mehrere Firmen (Kurzfassung)

Jede Firma besitzt einen vollständig getrennten Datenordner mit eigener Datenbank, eigenen Steuernummern, Kunden, Artikeln und Rechnungsnummernkreisen. Ihre bisherigen Daten werden beim Update unverändert zur ersten Firma; es wird nichts verschoben. Über „Aktive Firma" in der Seitenleiste legen Sie neue Firmen an, benennen sie um, wechseln zwischen ihnen und löschen nicht mehr benötigte Firmen (nach Eingabe des Firmennamens; vorher wird automatisch eine Sicherungskopie angelegt; die erste Firma bleibt erhalten). Sicherungen gelten immer nur für die aktive Firma und tragen ihren Namen im Dateinamen. Der Start mit `--user-data-dir` funktioniert wie bisher, deaktiviert dann aber den Firmenwechsel.

## Build and testing notes

`better-sqlite3` 13 is an N-API addon with prebuilt binaries for Windows and macOS (x64 and arm64); the `postinstall` script still prepares it for Electron. Run `npm ci` after pulling dependency changes and run `npm test` rather than loading the native addon under a different Node ABI. Native Windows and both Mac builds run the same storage tests and packaged migration/backup/recovery workflows.
