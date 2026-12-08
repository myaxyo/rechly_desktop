// Multi-company ("Firmen") end-to-end: legacy upgrade, create, switch, rename.
// Runs against a sandboxed HOME so Electron's default userData is isolated
// (linux: $HOME/.config/Rechly, macOS: ~/Library/Application Support/Rechly,
// Windows: %APPDATA%/Rechly via the env below).
const { _electron } = require(process.env.RECHLY_PLAYWRIGHT_PATH || "playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const root = path.resolve(__dirname, "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-companies-home-"));
const env = {
  ...process.env,
  HOME: home,
  XDG_CONFIG_HOME: path.join(home, ".config"),
  APPDATA: path.join(home, "AppData", "Roaming"),
  LOCALAPPDATA: path.join(home, "AppData", "Local"),
};
const imagesDir = path.join(root, "docs", "images");
fs.mkdirSync(imagesDir, { recursive: true });
const errors = [];

async function launch(extraArgs) {
  const app = await _electron.launch({
    executablePath: require(path.join(root, "node_modules/electron")),
    args: [root, "--no-sandbox", "--disable-gpu", ...extraArgs],
    env,
  });
  const page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.waitForFunction(() => window.rechly);
  return { app, page };
}
async function windowTitle(app) {
  return app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
}
async function waitActive(page, name) {
  for (let i = 0; i < 80; i++) {
    try {
      // Require the reloaded renderer too: __activeCompanyName is set by
      // companies.js on DOMContentLoaded, so the old page cannot match.
      const active = await page.evaluate(async () =>
        window.rechly?.listCompanies && window.__activeCompanyName
          ? (await window.rechly.listCompanies()).active.name === window.__activeCompanyName
            ? window.__activeCompanyName
            : null
          : null,
      );
      if (active === name) return;
    } catch {
      /* renderer is reloading */
    }
    await page.waitForTimeout(250);
  }
  throw new Error("Active company never became " + name);
}

(async () => {
  // Phase 1: seed a legacy (pre-multi-company) vault via --user-data-dir,
  // exactly like an existing v1.7.0 user. No profiles.json may appear there.
  // Electron's default userData below the sandboxed home, per platform.
  const userData =
    process.platform === "darwin"
      ? path.join(home, "Library", "Application Support", "Rechly")
      : process.platform === "win32"
        ? path.join(env.APPDATA, "Rechly")
        : path.join(env.XDG_CONFIG_HOME, "Rechly");
  {
    const { app, page } = await launch(["--user-data-dir=" + userData]);
    try {
      const note = await page.locator("#company-switcher").innerText();
      assert.match(note, /--user-data-dir/);
      await page.evaluate(async () => {
        const api = window.rechly;
        const company = await api.getCompany();
        await api.saveCompany({ ...company, name: "Musterfirma GmbH" });
        await api.completeOnboarding({ cloud_ai_opt_in: false, remove_sample_data: false });
        const next = await api.getNextInvoiceNumber();
        const client = await api.createClient({ name: "Kunde A GmbH" });
        await api.createInvoice({
          invoice_number: next, client_id: client.id,
          issue_date: "2026-12-01", due_date: "2026-12-15", status: "draft",
          items: [{ description: "Beratung A", quantity: 1, price: 100, tax_rate_percent: 19 }],
          subtotal: 100, total_vat: 19, total_gross: 119,
        });
      });
    } finally {
      await app.close();
    }
  }
  assert.equal(fs.existsSync(path.join(userData, "profiles.json")), false);
  assert.ok(fs.existsSync(path.join(userData, "rechly.sqlite")));

  // Phase 2: normal launch. The legacy folder becomes company 1 in place.
  const { app, page } = await launch([]);
  try {
    assert.equal(await app.evaluate(({ app }) => app.getPath("userData")), userData);
    assert.ok(fs.existsSync(path.join(userData, "profiles.json")));
    await page.waitForSelector("#company-switcher-button");
    assert.match(await page.locator("#company-switcher-button").innerText(), /Musterfirma GmbH/);
    assert.equal(await windowTitle(app), "Rechly Desktop — Musterfirma GmbH");
    const invoicesA = await page.evaluate(() => window.rechly.getInvoices());
    assert.ok(invoicesA.some((i) => i.items?.[0]?.description === "Beratung A"), "legacy invoice kept");
    const nextA = await page.evaluate(() => window.rechly.getNextInvoiceNumber());

    // Create Firma B through the UI.
    await page.locator("#company-switcher-button").click();
    await page.waitForSelector("#modal-companies", { state: "visible" });
    await page.screenshot({ path: path.join(imagesDir, "multi-company-switcher.png") });
    await page.locator("#company-list-new").click();
    await page.waitForSelector("#modal-company-new", { state: "visible" });
    await page.locator("#company-new-name").fill("Beispiel Fotografie");
    await page.screenshot({ path: path.join(imagesDir, "multi-company-new.png") });
    await page.locator("#company-new-create").click();
    await waitActive(page, "Beispiel Fotografie");
    // Fresh company: onboarding appears like on a new install.
    await page.waitForFunction(() => {
      const el = document.getElementById("onboarding");
      return el && getComputedStyle(el).display !== "none";
    });
    assert.equal(await windowTitle(app), "Rechly Desktop — Beispiel Fotografie");

    await page.evaluate(() => window.rechly.completeOnboarding({ cloud_ai_opt_in: false, remove_sample_data: false }));
    await page.reload();
    await page.waitForSelector("#company-switcher-button");
    const createdB = await page.evaluate(async () => {
      const api = window.rechly;
      const company = await api.getCompany();
      await api.saveCompany({ ...company, name: "Beispiel Fotografie" });
      const next = await api.getNextInvoiceNumber();
      const client = await api.createClient({ name: "Kunde B Studio" });
      const invoice = await api.createInvoice({
        invoice_number: next, client_id: client.id,
        issue_date: "2026-12-02", due_date: "2026-12-16", status: "draft",
        items: [{ description: "Fotoshooting B", quantity: 1, price: 200, tax_rate_percent: 19 }],
        subtotal: 200, total_vat: 38, total_gross: 238,
      });
      return { next, number: invoice.invoice_number };
    });
    // B has its own number range: after its own sample …-001 it continues at
    // …-002, while A (sample + seeded invoice) already waits at …-003.
    assert.match(nextA, /-003$/);
    assert.match(createdB.next, /-002$/);
    const clientsB = await page.evaluate(() => window.rechly.getClients());
    assert.equal(clientsB.some((c) => c.name === "Kunde A GmbH"), false);

    // Switch back to Firma A through the UI; only A's data may show. An open
    // invoice editor must first trigger the unsaved-edits confirmation.
    await page.evaluate(() => createNewInvoice());
    await page.waitForSelector("#save-document");
    await page.locator("#company-switcher-button").click();
    await page.waitForSelector("#modal-companies", { state: "visible" });
    await page.locator('[data-company-id="default"] [data-switch]').click();
    await page.waitForSelector("#modal-company-confirm", { state: "visible" });
    await page.locator("#company-confirm-yes").click();
    await waitActive(page, "Musterfirma GmbH");
    assert.equal(await windowTitle(app), "Rechly Desktop — Musterfirma GmbH");
    await page.waitForSelector("#company-switcher-button");
    const backA = await page.evaluate(async () => ({
      invoices: await window.rechly.getInvoices(),
      clients: await window.rechly.getClients(),
      next: await window.rechly.getNextInvoiceNumber(),
    }));
    assert.ok(backA.invoices.some((i) => i.items?.[0]?.description === "Beratung A"));
    assert.equal(backA.invoices.some((i) => i.items?.[0]?.description === "Fotoshooting B"), false);
    assert.equal(backA.clients.some((c) => c.name === "Kunde B Studio"), false);
    // Issuing in B did not advance A's range.
    assert.equal(backA.next, nextA);

    // Backup of the active company carries its slug in the default filename.
    const backupDest = path.join(home, "backup-out.rechly-backup");
    await app.evaluate(({ dialog, shell }, dest) => {
      globalThis.__saveOptions = null;
      dialog.showSaveDialog = async (_win, options) => {
        globalThis.__saveOptions = options;
        return { canceled: false, filePath: dest };
      };
      shell.showItemInFolder = () => {};
    }, backupDest);
    const exported = await page.evaluate(() => window.rechly.exportBackup("test-only-long-passphrase"));
    assert.equal(exported.success, true);
    const saveOptions = await app.evaluate(() => globalThis.__saveOptions);
    assert.match(saveOptions.defaultPath, /^Rechly_Backup_Musterfirma_GmbH_\d{4}-\d{2}-\d{2}\.rechly-backup$/);
    assert.match(saveOptions.title, /Musterfirma GmbH/);

    // Rename through the UI; list, sidebar and window title follow.
    await page.locator("#company-switcher-button").click();
    await page.waitForSelector("#modal-companies", { state: "visible" });
    // Final switcher screenshot shows both companies with the active mark.
    await page.screenshot({ path: path.join(imagesDir, "multi-company-switcher.png") });
    await page.locator('[data-company-id="default"] [data-rename]').click();
    await page.waitForSelector("#modal-company-rename", { state: "visible" });
    await page.locator("#company-rename-name").fill("Musterfirma GmbH (Hauptsitz)");
    await page.locator("#company-rename-save").click();
    await page.waitForFunction(
      () => document.querySelector("#company-switcher-button")?.textContent.includes("Hauptsitz"),
    );
    assert.equal(await windowTitle(app), "Rechly Desktop — Musterfirma GmbH (Hauptsitz)");
    await page.locator(".sidebar").screenshot({ path: path.join(imagesDir, "multi-company-sidebar.png") });

    assert.deepEqual(errors, []);
    console.log("PASS: legacy upgrade in place, create/switch/rename companies, isolated clients/invoices/number ranges, backup filename slug, window titles. Home:", home);
  } finally {
    await app.close();
  }

  // Phase 3: corrupt the active company's database. The recovery screen must
  // offer the other company, and opening it must load the normal UI.
  fs.writeFileSync(path.join(userData, "rechly.sqlite"), "broken database");
  {
    const { app: app3, page: page3 } = await launch([]);
    try {
      await page3.waitForSelector(".recovery-page");
      const openOther = page3.locator('#recovery-company-list button', { hasText: "Beispiel Fotografie" });
      await openOther.waitFor({ state: "visible" });
      await openOther.click();
      await waitActive(page3, "Beispiel Fotografie");
      await page3.waitForSelector("#company-switcher-button");
      assert.match(await page3.locator("#company-switcher-button").innerText(), /Beispiel Fotografie/);
      assert.equal(await windowTitle(app3), "Rechly Desktop — Beispiel Fotografie");
      assert.deepEqual(errors, []);
      console.log("PASS: recovery screen opens another company while the active one is corrupt.");
    } finally {
      await app3.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
