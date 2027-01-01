const { _electron } = require(
  process.env.RECHLY_PLAYWRIGHT_PATH || "playwright-core",
);
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { execFileSync } = require("node:child_process"),
  assert = require("node:assert/strict");
const { getDefaultStore } = require("../out/storeDefaults");
const root = path.resolve(__dirname, ".."),
  profile = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-storage-ui-")),
  artifacts = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-storage-files-"));
const legacy = getDefaultStore();
legacy.company.name = "Legacy Migration Test";
legacy.onboarding = {
  completed_at: new Date().toISOString(),
  storage_consent_at: new Date().toISOString(),
  cloud_ai_opt_in: false,
};
fs.writeFileSync(
  path.join(profile, "rechly_vault.json"),
  JSON.stringify(legacy),
);
const launch = () =>
  _electron.launch({
    executablePath:
      process.env.RECHLY_EXECUTABLE ||
      require(path.join(root, "node_modules/electron")),
    args: [
      ...(process.env.RECHLY_EXECUTABLE ? [] : [root]),
      "--no-sandbox",
      "--disable-gpu",
      "--user-data-dir=" + profile,
    ],
  });
(async () => {
  let app = await launch();
  try {
    let page = await app.firstWindow();
    await app.evaluate(({ shell }) => {
      shell.showItemInFolder = () => {};
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.waitForSelector(".business-hero");
    assert.equal(
      (await page.evaluate(() => window.rechly.getCompany())).name,
      "Legacy Migration Test",
    );
    assert.ok(fs.existsSync(path.join(profile, "rechly.sqlite")));
    assert.ok(fs.existsSync(path.join(profile, "rechly_vault.json")));
    await page.locator("#nav-settings").click();
    await page.locator("#settings-tab-data").click();
    await page.waitForFunction(() =>
      document.getElementById("storage-status")?.textContent.includes("SQLite"),
    );
    assert.match(
      await page.locator("#storage-status").innerText(),
      /nicht verschlüsselt/,
    );
    const backup = path.join(artifacts, "protected.rechly-backup");
    await app.evaluate(({ dialog }, p) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: p });
    }, backup);
    await page
      .getByRole("button", { name: /Tresor-Backup exportieren/ })
      .click();
    await page
      .locator("#storage-form [name=password]")
      .fill("storage-test-password");
    await page
      .locator("#storage-form [name=confirmation]")
      .fill("does-not-match-yet");
    await page.locator("#storage-submit").click();
    await page.waitForFunction(() =>
      document.getElementById("storage-error").textContent.includes("überein"),
    );
    await page
      .locator("#storage-form [name=confirmation]")
      .fill("storage-test-password");
    await page.locator("#storage-submit").click();
    await page.waitForSelector("#storage-dialog", { state: "hidden" });
    assert.equal(
      fs.readFileSync(backup).includes(Buffer.from("Legacy Migration Test")),
      false,
    );
    await page.evaluate(async () => {
      const c = await window.rechly.getCompany();
      await window.rechly.saveCompany({ ...c, name: "Changed after backup" });
    });
    await app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
    }, backup);
    await page
      .getByRole("button", { name: /Tresor aus Datei wiederherstellen/ })
      .click();
    await page
      .locator("#storage-form [name=password]")
      .fill("incorrect-long-password");
    await page.locator("#storage-submit").click();
    await page.waitForFunction(() =>
      document
        .getElementById("storage-error")
        .textContent.includes("Falsches Passwort"),
    );
    assert.equal(
      (await page.evaluate(() => window.rechly.getCompany())).name,
      "Changed after backup",
    );
    await page
      .locator("#storage-form [name=password]")
      .fill("storage-test-password");
    await page.locator("#storage-submit").click();
    await page.waitForSelector(".storage-counts");
    assert.match(
      await page.locator("#storage-body").innerText(),
      /Legacy Migration Test/,
    );
    assert.equal(
      (await page.evaluate(() => window.rechly.getCompany())).name,
      "Changed after backup",
    );
    await page.screenshot({
      path: path.join(artifacts, "restore-preview.png"),
    });
    await page.locator("#storage-submit").click();
    await page.waitForSelector("#storage-dialog", { state: "hidden" });
    assert.equal(
      (await page.evaluate(() => window.rechly.getCompany())).name,
      "Legacy Migration Test",
    );
    assert.ok(
      fs
        .readdirSync(path.join(profile, "recovery"))
        .some((n) => n.startsWith("before-restore-")),
    );
    await page.locator("#nav-settings").click();
    await page.locator("#settings-tab-data").click();
    await page.locator("#storage-status").scrollIntoViewIfNeeded();
    await page.waitForFunction(() =>
      document.getElementById("storage-status")?.textContent.includes("SQLite"),
    );
    await page.screenshot({
      path: path.join(artifacts, "storage-settings.png"),
    });

    // Second folder: chosen in the system dialog, filled in the background, failure shown, switched off.
    const copies = page.locator(".storage-copies");
    assert.match(await copies.innerText(), /Diese Kopien sind nicht verschlüsselt/);
    const drive = path.join(artifacts, "second-drive");
    fs.mkdirSync(drive);
    const choose = (folder) => app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
    }, folder);
    await choose(profile);
    await page.locator("[data-choose-copy-folder]").click();
    await page.waitForFunction(() => document.getElementById("toast").innerText.includes("anderen Ordner"));
    await choose(drive);
    await page.locator("[data-choose-copy-folder]").click();
    await page.waitForFunction(() => /Zuletzt erfolgreich kopiert/.test(document.querySelector(".storage-copies").innerText));
    const local = fs.readdirSync(path.join(profile, "recovery")).sort();
    const [copyFolder] = fs.readdirSync(drive);
    assert.deepEqual(fs.readdirSync(path.join(drive, copyFolder)).sort(), local);
    await copies.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(artifacts, "second-folder.png") });
    fs.renameSync(drive, drive + "-offline");
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.waitForSelector(".business-hero");
    await page.evaluate(() => window.rechly.createClient({ name: "Gespeichert ohne Laufwerk" }));
    assert.ok((await page.evaluate(() => window.rechly.getClients())).some((c) => c.name === "Gespeichert ohne Laufwerk"));
    await page.locator("#nav-settings").click();
    await page.locator("#settings-tab-data").click();
    await page.waitForFunction(() => /Fehlgeschlagen am .*nicht erreichbar/.test(document.querySelector(".storage-copies")?.innerText || ""));
    assert.match(await page.locator(".storage-copies").innerText(), /Zuletzt erfolgreich kopiert/);
    await page.locator(".storage-copies").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(artifacts, "second-folder-offline.png") });
    if (process.platform !== "win32") {
      // A drive that never answers (here: a pipe nobody writes to) must not keep the app from quitting.
      fs.renameSync(drive + "-offline", drive);
      const pipe = path.join(profile, "recovery", "daily-2020-01-01.sqlite");
      execFileSync("mkfifo", [pipe]);
      await app.close();
      app = await launch();
      page = await app.firstWindow();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.waitForSelector(".business-hero");
      assert.equal(await page.evaluate(async () => (await window.rechly.getStorageInfo()).copies.running), true);
      const exited = new Promise((resolve) => app.process().once("exit", () => resolve("quit")));
      const giveUp = new Promise((resolve) => setTimeout(() => resolve("still running"), 10000));
      await app.evaluate(({ app: main }) => { setTimeout(() => main.quit(), 100); });
      const outcome = await Promise.race([exited, giveUp]);
      if (outcome !== "quit") app.process().kill("SIGKILL");
      assert.equal(outcome, "quit");
      fs.unlinkSync(pipe);
      fs.renameSync(drive, drive + "-offline");
      app = await launch();
      page = await app.firstWindow();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.waitForSelector(".business-hero");
      await page.locator("#nav-settings").click();
      await page.locator("#settings-tab-data").click();
    }
    await page.locator("[data-remove-copy-folder]").click();
    await page.waitForSelector("[data-remove-copy-folder]", { state: "detached" });
    assert.equal(fs.readdirSync(path.join(drive + "-offline", copyFolder)).length, local.length, "switching off deletes nothing");
    await app.close();
    const original = path.join(profile, "rechly.sqlite");
    fs.writeFileSync(original, "corrupt original database");
    app = await launch();
    page = await app.firstWindow();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.waitForSelector(".recovery-page");
    assert.equal(
      fs.readFileSync(original, "utf8"),
      "corrupt original database",
    );
    await app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
    }, backup);
    await page.locator("#recover-backup").click();
    await page
      .locator("#storage-form [name=password]")
      .fill("storage-test-password");
    await page.locator("#storage-submit").click();
    await page.waitForSelector(".storage-counts");
    await page.locator("#storage-submit").click();
    await page.waitForSelector("#storage-dialog", { state: "hidden" });
    assert.equal(
      fs.readFileSync(original, "utf8"),
      "corrupt original database",
    );
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await page.waitForSelector(".business-hero");
    assert.equal(
      (await page.evaluate(() => window.rechly.getCompany())).name,
      "Legacy Migration Test",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS: legacy migration, storage disclosure, encrypted backup UI, wrong-password protection, reviewed restore, pre-restore snapshot, corruption recovery, retained original and restart. Artifacts:",
      artifacts,
    );
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
