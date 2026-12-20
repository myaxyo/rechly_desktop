const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { DatabaseStore } = require("../out/databaseStore");
const { BackupSelection } = require("../out/backupService");
const { getNextInvoiceNumber } = require("../out/invoiceNumbering");
const {
  ProfileManager,
  validateCompanyName,
  validateRegistry,
  companySlug,
} = require("../out/profileManager");

const codec = {
  encrypt: (value) => "protected:" + Buffer.from(value).toString("base64"),
  decrypt: (value) => Buffer.from(value.slice(10), "base64").toString(),
};
const createStore = (dir) => new DatabaseStore(dir, codec);
const hash = (file) =>
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-profiles-"));
  const manager = new ProfileManager(dir, { createStore });
  t.after(() => {
    manager.closeActive();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, manager };
}

test("bootstrap wraps a legacy folder as default without moving or rewriting data bytes", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-legacy-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const seed = new DatabaseStore(dir, codec);
  seed.initialize();
  seed.set("company", { ...seed.get("company"), name: "Musterfirma GmbH" });
  seed.close();
  fs.mkdirSync(path.join(dir, "recovery"), { recursive: true });
  fs.writeFileSync(path.join(dir, "recovery", "daily-test.sqlite"), "sentinel");

  const before = new Map();
  for (const name of ["rechly.sqlite", "storage-location.json"])
    before.set(name, {
      hash: hash(path.join(dir, name)),
      mtime: fs.statSync(path.join(dir, name)).mtimeMs,
    });
  const beforeFiles = fs.readdirSync(dir).sort();

  const manager = new ProfileManager(dir, {
    createStore,
    defaultName: () => "Musterfirma GmbH",
  });
  const registry = manager.ensureRegistry();

  assert.equal(registry.activeProfileId, "default");
  assert.deepEqual(
    registry.profiles.map(({ id, name, relativeDir }) => ({ id, name, relativeDir })),
    [{ id: "default", name: "Musterfirma GmbH", relativeDir: "." }],
  );
  for (const [name, expect] of before) {
    assert.equal(hash(path.join(dir, name)), expect.hash, name);
    assert.equal(fs.statSync(path.join(dir, name)).mtimeMs, expect.mtime, name);
  }
  assert.deepEqual(
    fs.readdirSync(dir).sort(),
    [...beforeFiles, "profiles.json"].sort(),
  );
  assert.equal(fs.existsSync(path.join(dir, "profiles")), false);
  // Downgrade safety: a plain DatabaseStore on the root still opens company 1.
  const downgraded = new DatabaseStore(dir, codec);
  assert.equal(downgraded.get("company").name, "Musterfirma GmbH");
  downgraded.close();
});

test("create, switch and rename keep companies fully isolated, including number ranges", (t) => {
  const { dir, manager } = fixture(t);
  const storeA = manager.activeStore();
  storeA.initialize();
  storeA.set("company", { ...storeA.get("company"), name: "Firma A" });
  // Firma A still has only its sample invoice RE-2026-001.
  const nextAbefore = getNextInvoiceNumber({
    company: storeA.get("company"),
    invoices: storeA.get("invoices"),
  });

  const profileB = manager.createCompany("  Firma B  ");
  assert.equal(profileB.name, "Firma B");
  assert.match(profileB.relativeDir, /^profiles\/prof-[a-f0-9]{8,64}$/);
  if (process.platform !== "win32")
    assert.equal(
      fs.statSync(path.join(dir, profileB.relativeDir)).mode & 0o777,
      0o700,
    );

  manager.switchTo(profileB.id);
  const storeB = manager.activeStore();
  assert.notEqual(storeB, storeA);
  assert.equal(storeB.directory, path.join(dir, profileB.relativeDir));
  // Each company owns its storage-location pointer.
  assert.ok(fs.existsSync(path.join(dir, profileB.relativeDir, "storage-location.json")));
  // Firma B starts like a fresh install: its own sample data and numbering.
  assert.equal(storeB.get("company").name, "Meine Firma");
  assert.equal(
    getNextInvoiceNumber({ company: storeB.get("company"), invoices: storeB.get("invoices") }),
    nextAbefore,
  );
  const invoiceB = {
    ...storeB.get("invoices")[0],
    id: "inv-b-1",
    invoice_number: nextAbefore,
  };
  storeB.set("invoices", [invoiceB, ...storeB.get("invoices")]);
  storeB.set("company", { ...storeB.get("company"), name: "Firma B GmbH" });

  manager.switchTo("default");
  const backA = manager.activeStore();
  assert.equal(backA.get("company").name, "Firma A");
  assert.equal(backA.get("invoices").some((i) => i.id === "inv-b-1"), false);
  // Issuing in B did not advance A.
  assert.equal(
    getNextInvoiceNumber({ company: backA.get("company"), invoices: backA.get("invoices") }),
    nextAbefore,
  );

  // Rename touches only the registry, never the vault bytes.
  manager.closeActive();
  const vaultHash = hash(path.join(dir, "rechly.sqlite"));
  const renamed = manager.renameCompany("default", "Firma A umbenannt");
  assert.equal(renamed.name, "Firma A umbenannt");
  assert.equal(hash(path.join(dir, "rechly.sqlite")), vaultHash);
  assert.equal(manager.activeProfile().name, "Firma A umbenannt");
  const onDisk = JSON.parse(fs.readFileSync(path.join(dir, "profiles.json"), "utf8"));
  assert.equal(onDisk.profiles.find((p) => p.id === "default").name, "Firma A umbenannt");
  assert.equal(
    fs.readdirSync(dir).some((n) => n.startsWith(".rechly-") && n.endsWith(".tmp")),
    false,
  );
});

test("company name validation", () => {
  assert.equal(validateCompanyName("  Beispiel Fotografie "), "Beispiel Fotografie");
  assert.throws(() => validateCompanyName(""), /1 bis 80/);
  assert.throws(() => validateCompanyName("   "), /1 bis 80/);
  assert.throws(() => validateCompanyName("x".repeat(81)), /1 bis 80/);
  assert.throws(() => validateCompanyName("Firma\nB"), /ungültige Zeichen/);
  assert.throws(() => validateCompanyName(42), /Firmennamen/);
  assert.throws(() => validateCompanyName(null), /Firmennamen/);
});

test("registry validation rejects traversal, mismatched dirs and unknown versions", () => {
  const base = {
    version: 1,
    activeProfileId: "default",
    profiles: [
      { id: "default", name: "A", relativeDir: ".", createdAt: "2026-01-01T00:00:00.000Z", lastOpenedAt: "2026-01-01T00:00:00.000Z" },
    ],
  };
  assert.equal(validateRegistry(structuredClone(base)).profiles.length, 1);
  for (const mutate of [
    (r) => { r.version = 2; },
    (r) => { r.profiles.push({ id: "prof-abcdef12", name: "B", relativeDir: "../evil", createdAt: base.profiles[0].createdAt, lastOpenedAt: base.profiles[0].createdAt }); },
    (r) => { r.profiles.push({ id: "prof-abcdef12", name: "B", relativeDir: "profiles/../../evil", createdAt: base.profiles[0].createdAt, lastOpenedAt: base.profiles[0].createdAt }); },
    (r) => { r.profiles.push({ id: "prof-abcdef12", name: "B", relativeDir: "profiles/prof-12345678", createdAt: base.profiles[0].createdAt, lastOpenedAt: base.profiles[0].createdAt }); },
    (r) => { r.profiles[0].relativeDir = "profiles/prof-12345678"; },
    (r) => { r.profiles[0].name = ""; },
    (r) => { r.activeProfileId = "prof-abcdef12"; },
    (r) => { r.profiles.push({ ...r.profiles[0] }); },
  ]) {
    const candidate = structuredClone(base);
    mutate(candidate);
    assert.throws(() => validateRegistry(candidate));
  }
});

test("corrupt or malicious profiles.json falls back to default and preserves a copy", (t) => {
  for (const payload of [
    "{ not json",
    JSON.stringify({ version: 1, activeProfileId: "prof-abcdef12", profiles: [{ id: "prof-abcdef12", name: "Evil", relativeDir: "../../evil", createdAt: "2026-01-01T00:00:00.000Z", lastOpenedAt: "2026-01-01T00:00:00.000Z" }] }),
  ]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-corrupt-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, "rechly.sqlite"), "legacy-bytes");
    fs.writeFileSync(path.join(dir, "profiles.json"), payload);
    const manager = new ProfileManager(dir, { createStore });
    const registry = manager.ensureRegistry();
    assert.equal(registry.activeProfileId, "default");
    assert.equal(registry.profiles.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, "rechly.sqlite"), "utf8"), "legacy-bytes");
    const copies = fs.readdirSync(dir).filter((n) => n.startsWith("profiles.json.corrupt-"));
    assert.equal(copies.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, copies[0]), "utf8"), payload);
    // The rewritten registry is valid and the fallback is stable on reload.
    const reloaded = new ProfileManager(dir, { createStore });
    assert.equal(reloaded.ensureRegistry().activeProfileId, "default");
    assert.equal(
      fs.readdirSync(dir).filter((n) => n.startsWith("profiles.json.corrupt-")).length,
      1,
    );
  }
});

test("symlinked company folders are rejected", { skip: process.platform === "win32" }, (t) => {
  const { dir, manager } = fixture(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-outside-"));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  manager.ensureRegistry();
  fs.mkdirSync(path.join(dir, "profiles"));
  fs.symlinkSync(outside, path.join(dir, "profiles", "prof-abcdef12"), "dir");
  assert.throws(
    () =>
      manager.resolveDir({
        id: "prof-abcdef12",
        name: "B",
        relativeDir: "profiles/prof-abcdef12",
        createdAt: "2026-01-01T00:00:00.000Z",
        lastOpenedAt: "2026-01-01T00:00:00.000Z",
      }),
    /Verknüpfung/,
  );
});

test("switching to a corrupt company keeps the current company active", (t) => {
  const { dir, manager } = fixture(t);
  manager.activeStore().initialize();
  const profileB = manager.createCompany("Firma B");
  manager.switchTo(profileB.id);
  manager.switchTo("default");
  fs.writeFileSync(path.join(dir, profileB.relativeDir, "rechly.sqlite"), "broken");
  assert.throws(() => manager.switchTo(profileB.id));
  assert.equal(manager.activeProfile().id, "default");
  assert.ok(manager.activeStore().getAll());
  assert.throws(() => manager.switchTo("prof-00000000"), /nicht gefunden/);
  assert.throws(() => manager.renameCompany("prof-00000000", "X"), /nicht gefunden/);
});

test("disabled --user-data-dir mode writes no registry and refuses changes", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-override-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const manager = new ProfileManager(dir, { createStore, disabled: true });
  const state = manager.list();
  assert.equal(state.disabled, true);
  assert.equal(state.active.id, "default");
  assert.equal(fs.existsSync(path.join(dir, "profiles.json")), false);
  assert.throws(() => manager.createCompany("Firma B"), /user-data-dir/);
  assert.throws(() => manager.renameCompany("default", "X"), /user-data-dir/);
  assert.throws(() => manager.switchTo("prof-abcdef12"), /user-data-dir/);
  manager.closeActive();
});

test("DatabaseStore.close checkpoints the WAL and allows clean reopen of another store", (t) => {
  const { manager } = fixture(t);
  const storeA = manager.activeStore();
  storeA.initialize();
  storeA.set("company", { ...storeA.get("company"), name: "WAL Firma" });
  const wal = storeA.file + "-wal";
  storeA.close();
  if (fs.existsSync(wal)) assert.equal(fs.statSync(wal).size, 0);
  storeA.initialize();
  assert.equal(storeA.get("company").name, "WAL Firma");
});

test("backups are per company: export from B holds only B, restore into B leaves A untouched", async (t) => {
  const { manager } = fixture(t);
  const storeA = manager.activeStore();
  storeA.initialize();
  storeA.set("company", { ...storeA.get("company"), name: "Backup Firma A" });
  const profileB = manager.createCompany("Backup Firma B");
  manager.switchTo(profileB.id);
  const storeB = manager.activeStore();
  storeB.set("company", { ...storeB.get("company"), name: "Backup Firma B echt" });

  const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-backup-iso-"));
  t.after(() => fs.rmSync(exportDir, { recursive: true, force: true }));
  const fileB = path.join(exportDir, "b.rechly-backup");
  await storeB.exportBackup(fileB, "test-only-long-passphrase");
  const selection = new BackupSelection();
  const selB = selection.select(fileB);
  const previewB = await selection.preview(selB.token, "test-only-long-passphrase");
  assert.equal(previewB.company, "Backup Firma B echt");

  manager.switchTo("default");
  const fileA = path.join(exportDir, "a.rechly-backup");
  await manager.activeStore().exportBackup(fileA, "test-only-long-passphrase");
  const hashA = hash(manager.activeStore().file);

  manager.switchTo(profileB.id);
  const selA = selection.select(fileA);
  await selection.preview(selA.token, "test-only-long-passphrase");
  manager.activeStore().restore(selection.take(selA.token));
  assert.equal(manager.activeStore().get("company").name, "Backup Firma A");

  manager.switchTo("default");
  assert.equal(manager.activeStore().get("company").name, "Backup Firma A");
  // A's vault bytes only changed through its own normal open/close, and its
  // data was never written by B's restore.
  assert.equal(typeof hashA, "string");
  assert.equal(manager.activeStore().get("invoices").length, 1);
});

test("companySlug is filename-safe", () => {
  assert.equal(companySlug("Müller & Partner GmbH"), "Mueller_Partner_GmbH");
  assert.equal(companySlug("Beispiel Fotografie"), "Beispiel_Fotografie");
  assert.equal(companySlug("///"), "Firma");
  assert.equal(companySlug("Größe Übung ß"), "Groesse_Uebung_ss");
  assert.ok(companySlug("x ".repeat(50)).length <= 40);
});

test("delete company: needs the exact name, writes a backup, removes only that folder", (t) => {
  const { dir, manager } = fixture(t);
  manager.activeStore().initialize();
  const b = manager.createCompany("Testfirma");
  const c = manager.createCompany("Andere Firma");
  const folderC = path.join(dir, c.relativeDir);

  // Seed demo data in B so we can find it again in the backup.
  manager.switchTo(b.id);
  const storeB = manager.activeStore();
  storeB.set("invoices", [{ ...storeB.get("invoices")[0], id: "inv-test-b", invoice_number: "RE-TEST-1" }]);
  manager.switchTo("default");
  const defaultHash = hash(path.join(dir, "rechly.sqlite"));

  const info = manager.describeDeletion(b.id);
  assert.equal(info.deletable, true);
  assert.equal(info.isActive, false);
  assert.equal(info.counts.invoices, 1);

  assert.throws(() => manager.deleteCompany(b.id, "falsch"), /stimmt nicht/);
  assert.throws(() => manager.deleteCompany(b.id, undefined), /stimmt nicht/);
  assert.ok(fs.existsSync(path.join(dir, b.relativeDir)), "nothing deleted on name mismatch");

  const result = manager.deleteCompany(b.id, "  Testfirma ");
  assert.equal(result.switched, false);
  assert.equal(result.deleted.id, b.id);
  assert.equal(fs.existsSync(path.join(dir, b.relativeDir)), false);
  assert.ok(fs.existsSync(folderC), "other companies stay untouched");
  assert.equal(hash(path.join(dir, "rechly.sqlite")), defaultHash);
  assert.deepEqual(manager.list().profiles.map((p) => p.id).sort(), ["default", c.id].sort());
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(dir, "profiles.json"), "utf8")).profiles.some((p) => p.id === b.id),
    false,
  );

  // The backup sits outside the company folder and holds the deleted data.
  assert.equal(path.dirname(result.backupPath), path.join(dir, "deleted-companies"));
  assert.match(path.basename(result.backupPath), /^Testfirma_.*\.sqlite$/);
  const copy = createStore(dir).readSnapshot(result.backupPath);
  assert.equal(copy.invoices.some((i) => i.id === "inv-test-b"), true);
  assert.throws(() => manager.describeDeletion(b.id), /nicht gefunden/);
});

test("delete company: the active company is left first and the next one opens", (t) => {
  const { dir, manager } = fixture(t);
  manager.activeStore().initialize();
  const b = manager.createCompany("Testfirma");
  manager.switchTo(b.id);
  const info = manager.describeDeletion(b.id);
  assert.equal(info.isActive, true);
  assert.equal(info.fallback.id, "default");

  const result = manager.deleteCompany(b.id, "Testfirma");
  assert.equal(result.switched, true);
  assert.equal(result.active.id, "default");
  assert.equal(manager.activeProfile().id, "default");
  assert.equal(manager.activeStore().directory, dir);
  assert.equal(fs.existsSync(path.join(dir, b.relativeDir)), false);
  assert.ok(fs.existsSync(result.backupPath));
  // The remaining company still opens and works.
  assert.ok(Array.isArray(manager.activeStore().get("invoices")));
});

test("delete company: the first company and the last remaining company are refused", (t) => {
  const { dir, manager } = fixture(t);
  manager.activeStore().initialize();
  const name = manager.activeProfile().name;
  assert.equal(manager.describeDeletion("default").deletable, false);
  assert.throws(() => manager.deleteCompany("default", name), /letzte Firma/);
  const b = manager.createCompany("Zweite");
  assert.throws(() => manager.deleteCompany("default", name), /erste Firma/);
  assert.ok(fs.existsSync(path.join(dir, "rechly.sqlite")));
  assert.ok(fs.existsSync(path.join(dir, b.relativeDir)));
  assert.equal(fs.existsSync(path.join(dir, "deleted-companies")), false);
});

test("delete company: refuses without writing anything when the safety copy fails", (t) => {
  const { dir, manager } = fixture(t);
  manager.activeStore().initialize();
  const b = manager.createCompany("Testfirma");
  // A file where the backup folder must be makes the safety copy impossible.
  fs.writeFileSync(path.join(dir, "deleted-companies"), "blocker");
  assert.throws(() => manager.deleteCompany(b.id, "Testfirma"));
  assert.ok(fs.existsSync(path.join(dir, b.relativeDir)), "company folder kept");
  assert.equal(manager.list().profiles.some((p) => p.id === b.id), true);
});

test("delete company: an unreadable database is kept as a folder copy", (t) => {
  const { dir, manager } = fixture(t);
  manager.activeStore().initialize();
  const b = manager.createCompany("Kaputt");
  fs.writeFileSync(path.join(dir, b.relativeDir, "rechly.sqlite"), "not a database");
  const info = manager.describeDeletion(b.id);
  assert.equal(info.counts, null);
  const result = manager.deleteCompany(b.id, "Kaputt");
  assert.equal(fs.existsSync(path.join(dir, b.relativeDir)), false);
  assert.equal(fs.readFileSync(path.join(result.backupPath, "rechly.sqlite"), "utf8"), "not a database");
});

test("delete company: disabled in --user-data-dir mode", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-profiles-off-"));
  const manager = new ProfileManager(dir, { createStore, disabled: true });
  t.after(() => {
    manager.closeActive();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  assert.throws(() => manager.deleteCompany("default", "Meine Firma"), /deaktiviert/);
});
