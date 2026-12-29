# Rechly Desktop

Offline invoicing app for freelancers and small businesses in Germany. Electron, main process in TypeScript (`src/`, compiled to `out/`), UI in plain HTML/CSS/JS (`ui/`), local SQLite vault. This repository is public: write every file, commit and pull request so a stranger can read it.

## Commands

- `npm run typecheck`, then `npm test` (builds, then runs `tests/*.test.cjs` in Electron). CI runs both.
- `npm test` runs the `*.test.cjs` files only. The `*.electron.cjs` files are UI checks that run in a real Electron window: `node scripts/run-desktop-tests.cjs tests/<file>.electron.cjs`.
- Tests use temporary vaults and never touch real data. Never point a test at a real vault or at real keys.

## Money, VAT and e-invoices

- Check the official rule first (UStG, XRechnung / EN 16931, ZUGFeRD, DATEV). Then write tests with exact cents.
- Desktop has its own rounding and VAT-per-rate code (`src/invoiceRules.ts`, `src/priceMode.ts`, `src/skonto.ts`). A fault found in `rechly_web` may exist here too and the other way round; say so in the pull request.
- Use the local calendar day helpers (`src/localDate.ts`), not UTC, for invoice dates.

## Texts and product rules

- German UI first, in the Sie-form. Every new UI text is wrapped in `T('German text')`, printed document text in `DT('German text')`, and gets an English entry in `ui/i18n-en.js`. `tests/i18n.test.cjs` fails otherwise.
- No legal promises in public wording ("rechtssicher", "GoBD-konform", "100 % offline"). Never call the AI a Steuerberater. Say "Open Source" or "kostenlos starten", not "für immer kostenlos". No prices or sales wording.
- Web and desktop each own different features; read `docs/PRODUCT_RULE.md` before porting a feature from one to the other.

## Changes

- Work on a branch and open a pull request. Do not merge, release or bump the version unless the owner says so: a version bump merged to `main` publishes a release by itself.
- Use invented demo data only: no real names, companies, addresses or e-mails in code, tests, docs or pull requests.
- Never write about security weaknesses, ways around a protection, servers, backups or secrets in commits, pull requests or docs.
- Commit and pull request text is a plain description of the change: no tool or session links, no co-author trailers.

## Helpers

Small read-only agents for searching, test runs and review are in `.claude/agents/` (see its README).
