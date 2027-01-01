"use strict";
// Second folder for automatic database copies: finished snapshots only, same retention, never in the way of saving.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseStore } = require("../out/databaseStore");
const { ProfileManager } = require("../out/profileManager");
const { SnapshotCopies } = require("../out/snapshotCopies");

const codec = {
  encrypt: (value) => "protected:" + Buffer.from(value).toString("base64"),
  decrypt: (value) => Buffer.from(value.slice(10), "base64").toString(),
};
/** Opened in a test; closed before the folders are removed, because Windows keeps open files. */
const opened = new WeakMap();
const closeLater = (t, close) => opened.set(t, [...(opened.get(t) || []), close]);
const tempDir = (t, name) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rechly-${name}-`));
  t.after(() => {
    for (const close of opened.get(t) || []) close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
  });
  return dir;
};
function openStore(t, dir = tempDir(t, "vault")) {
  const store = new DatabaseStore(dir, codec);
  closeLater(t, () => store.close());
  store.initialize();
  return store;
}
/** Names of the copies in the one folder that Rechly made inside `target`. */
function copiesIn(target) {
  const folders = fs.readdirSync(target);
  assert.equal(folders.length, 1, folders.join());
  return fs.readdirSync(path.join(target, folders[0])).sort();
}
const snapshots = (store) => fs.readdirSync(store.backupDirectory).sort();

test("copies every local snapshot, readable as a backup, and leaves the live database where it is", async (t) => {
  const store = openStore(t);
  const target = tempDir(t, "second");
  store.snapshot("before-restore");
  await store.copies.choose(target);
  await store.copies.idle();
  assert.deepEqual(copiesIn(target), snapshots(store), "an existing snapshot is copied when the folder is chosen");
  store.restore(store.getAll());
  await store.copies.idle();
  assert.equal(snapshots(store).length, 2);
  assert.deepEqual(copiesIn(target), snapshots(store));
  const folder = store.getInfo().copies.copyFolder;
  assert.equal(path.dirname(folder), target);
  const copy = path.join(folder, copiesIn(target)[1]);
  assert.deepEqual(store.readSnapshot(copy).company, store.get("company"));
  assert.ok(fs.readFileSync(copy).equals(fs.readFileSync(path.join(store.backupDirectory, path.basename(copy)))));
  if (process.platform !== "win32") assert.equal(fs.statSync(copy).mode & 0o777, 0o600);
  assert.equal(path.dirname(store.getVaultPath()), store.directory);
  const status = store.getInfo().copies;
  assert.equal(status.error, "");
  assert.equal(status.lastSuccess.newest, copiesIn(target)[1]);
  assert.ok(Date.now() - Date.parse(status.lastSuccess.at) < 60_000);
});

test("keeps as many copies as local snapshots and never touches other files", async (t) => {
  const store = openStore(t);
  const target = tempDir(t, "second");
  await store.copies.choose(target);
  await store.copies.idle();
  const folder = store.getInfo().copies.copyFolder;
  fs.mkdirSync(folder, { recursive: true });
  for (let day = 1; day <= 9; day++) fs.writeFileSync(path.join(folder, `daily-2026-01-0${day}.sqlite`), "old");
  fs.writeFileSync(path.join(folder, "Notizen.txt"), "own file");
  fs.writeFileSync(path.join(folder, "daily-eigene-Datei.sqlite"), "own file");
  fs.writeFileSync(path.join(folder, ".rechly-daily-2026-01-01.sqlite.tmp"), "left over from an interrupted copy");
  for (let i = 0; i < 5; i++) {
    store.snapshot("before-restore");
    await store.copies.idle();
  }
  const names = copiesIn(target);
  assert.deepEqual(names.filter((n) => n.startsWith("before-restore-")), snapshots(store));
  assert.equal(snapshots(store).length, 3);
  assert.deepEqual(names.filter((n) => /^daily-\d/.test(n)), [3, 4, 5, 6, 7, 8, 9].map((d) => `daily-2026-01-0${d}.sqlite`));
  assert.ok(names.includes("Notizen.txt") && names.includes("daily-eigene-Datei.sqlite"));
  assert.equal(names.some((n) => n.endsWith(".tmp")), false);
});

test("an unreachable folder does not disturb saving, is reported, and is caught up later", async (t) => {
  const store = openStore(t);
  const target = path.join(tempDir(t, "drive"), "nas");
  fs.mkdirSync(target);
  await store.copies.choose(target);
  await store.copies.idle();
  store.snapshot("before-restore");
  await store.copies.idle();
  const before = store.getInfo().copies.lastSuccess;
  fs.renameSync(target, target + "-offline");

  store.snapshot("before-restore");
  store.set("clients", [...store.get("clients"), { id: "c-new", name: "Beispiel GmbH" }]);
  assert.equal(store.get("clients").at(-1).name, "Beispiel GmbH");
  await store.copies.idle();
  const failed = store.getInfo().copies;
  assert.match(failed.error, /nicht erreichbar/);
  assert.ok(Date.parse(failed.errorAt) > 0);
  assert.deepEqual(failed.lastSuccess, before, "the last successful copy stays visible");
  assert.equal(fs.existsSync(target), false, "a missing folder is not created");

  fs.renameSync(target + "-offline", target);
  store.close();
  store.initialize();
  await store.copies.idle();
  assert.deepEqual(copiesIn(target), snapshots(store));
  assert.equal(store.getInfo().copies.error, "");
});

test("an empty mount point is not mistaken for the drive", async (t) => {
  const store = openStore(t);
  const target = path.join(tempDir(t, "drive"), "nas");
  fs.mkdirSync(target);
  store.snapshot("before-restore");
  await store.copies.choose(target);
  await store.copies.idle();
  fs.renameSync(target, target + "-offline");
  fs.mkdirSync(target);
  store.snapshot("before-restore");
  await store.copies.idle();
  assert.match(store.getInfo().copies.error, /nicht gefunden/);
  assert.deepEqual(fs.readdirSync(target), []);
  await store.copies.choose(target);
  await store.copies.idle();
  assert.deepEqual(copiesIn(target), snapshots(store), "choosing the folder again starts afresh");
});

test("a folder that never answers is reported, and saving goes on", async (t) => {
  const dir = tempDir(t, "vault");
  const target = tempDir(t, "second");
  const recovery = path.join(dir, "recovery");
  fs.mkdirSync(recovery);
  fs.writeFileSync(path.join(recovery, "daily-2027-01-01.sqlite"), "snapshot");
  let hang = false;
  const files = { ...fs.promises, readdir: (p, ...rest) => (hang && String(p).startsWith(target) ? new Promise(() => {}) : fs.promises.readdir(p, ...rest)) };
  const copies = new SnapshotCopies(dir, recovery, { files, timeoutMs: 50 });
  await copies.choose(target);
  await copies.idle();
  assert.equal(copies.status().error, "");
  hang = true;
  copies.start();
  await copies.idle();
  assert.match(copies.status().error, /antwortet nicht/);
});

test("a drive that stops answering during a copy is reported, and another folder can be chosen", async (t) => {
  const dir = tempDir(t, "vault");
  const stuck = tempDir(t, "stuck");
  const other = tempDir(t, "other");
  const recovery = path.join(dir, "recovery");
  fs.mkdirSync(recovery);
  fs.writeFileSync(path.join(recovery, "daily-2027-01-01.sqlite"), "snapshot");
  const files = { ...fs.promises, copyFile: (from, to) => (String(to).startsWith(stuck) ? new Promise(() => {}) : fs.promises.copyFile(from, to)) };
  const waitUntil = async (done) => {
    for (let i = 0; i < 100 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(done());
  };
  const patient = new SnapshotCopies(dir, recovery, { files });
  await patient.choose(stuck);
  await patient.choose(other);
  await waitUntil(() => patient.status().lastSuccess);
  assert.deepEqual(copiesIn(other), ["daily-2027-01-01.sqlite"], "the stuck copy does not hold up the new folder");

  const copies = new SnapshotCopies(dir, recovery, { files, copyTimeoutMs: 30 });
  await copies.choose(stuck);
  await waitUntil(() => copies.status().error);
  assert.match(copies.status().error, /antwortet nicht/);
});

test("an interrupted copy leaves no file that looks finished", async (t) => {
  const dir = tempDir(t, "vault");
  const target = tempDir(t, "second");
  const recovery = path.join(dir, "recovery");
  fs.mkdirSync(recovery);
  fs.writeFileSync(path.join(recovery, "daily-2027-01-01.sqlite"), "a finished snapshot");
  const files = { ...fs.promises, copyFile: async (_from, to) => fs.writeFileSync(to, "a fin") };
  const copies = new SnapshotCopies(dir, recovery, { files });
  await copies.choose(target);
  await copies.idle();
  assert.match(copies.status().error, /unvollständig/);
  assert.deepEqual(copiesIn(target), []);
});

test("a snapshot that could not be finished is never offered for copying", (t) => {
  const store = openStore(t);
  const original = store.checkDatabase;
  store.checkDatabase = () => { throw new Error("check failed"); };
  assert.throws(() => store.snapshot("before-restore"), /check failed/);
  store.checkDatabase = original;
  assert.deepEqual(snapshots(store), []);
  const seen = [];
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => { seen.push([path.extname(from), fs.existsSync(to)]); return rename(from, to); };
  t.after(() => { fs.renameSync = rename; });
  store.snapshot("before-restore");
  assert.deepEqual(seen, [[".tmp", false]], "the final name appears only after the check");
});

test("refuses folders that hold the live data, and can be switched off without deleting copies", async (t) => {
  const store = openStore(t);
  for (const inside of [store.directory, store.backupDirectory]) {
    fs.mkdirSync(inside, { recursive: true });
    await assert.rejects(store.copies.choose(inside), /anderen Ordner/);
  }
  await assert.rejects(store.copies.choose(path.join(store.directory, "..", "missing-folder-x")), /nicht erreichbar/);
  const target = tempDir(t, "second");
  store.snapshot("before-restore");
  await store.copies.choose(target);
  await store.copies.idle();
  store.copies.remove();
  store.snapshot("before-restore");
  await store.copies.idle();
  assert.equal(copiesIn(target).length, 1);
  assert.equal(store.getInfo().copies.folder, "");
});

test("keeps the folder as it was picked, and accepts drives without a resolvable path", async (t) => {
  const dir = tempDir(t, "vault");
  const target = tempDir(t, "second");
  const recovery = path.join(dir, "recovery");
  fs.mkdirSync(recovery);
  fs.writeFileSync(path.join(recovery, "daily-2027-01-01.sqlite"), "snapshot");
  // Some virtual drives on Windows answer everything except this one question.
  const realpath = async (p) => {
    if (String(p).startsWith(target)) throw Object.assign(new Error("EISDIR: illegal operation on a directory"), { code: "EISDIR" });
    return fs.promises.realpath(p);
  };
  const copies = new SnapshotCopies(dir, recovery, { files: { ...fs.promises, realpath } });
  await copies.choose(target);
  await copies.idle();
  assert.equal(copies.status().folder, target);
  assert.deepEqual(copiesIn(target), ["daily-2027-01-01.sqlite"]);

  // A mapped drive resolves to its network address; the letter that the user knows is kept.
  const link = path.join(tempDir(t, "links"), "drive");
  fs.symlinkSync(target, link, "junction");
  const linked = new SnapshotCopies(dir, recovery);
  await linked.choose(link);
  await linked.idle();
  assert.equal(linked.status().folder, link);
  const inside = path.join(path.dirname(link), "vault");
  fs.symlinkSync(dir, inside, "junction");
  await assert.rejects(linked.choose(inside), /anderen Ordner/, "a link to the live data is still recognised");
});

test("each company has its own folder, and companies may share one place", async (t) => {
  const root = tempDir(t, "profiles");
  const manager = new ProfileManager(root, { createStore: (dir) => new DatabaseStore(dir, codec) });
  closeLater(t, () => manager.closeActive());
  const target = tempDir(t, "second");
  const first = manager.activeStore();
  first.initialize();
  assert.equal(first.getInfo().copies.folder, "");
  first.snapshot("before-restore");
  await first.copies.choose(target);
  await first.copies.idle();

  const second = manager.createCompany("Beispiel Zwei");
  manager.switchTo(second.id);
  assert.equal(manager.activeStore().getInfo().copies.folder, "", "a new company has no second folder");
  await assert.rejects(manager.activeStore().copies.choose(path.join(root, "recovery")), /anderen Ordner/, "another company's data folder");
  manager.activeStore().snapshot("before-restore");
  await manager.activeStore().copies.choose(target);
  await manager.activeStore().copies.idle();
  const folders = fs.readdirSync(target);
  assert.equal(folders.length, 2);
  for (const folder of folders) assert.equal(fs.readdirSync(path.join(target, folder)).length, 1);

  manager.switchTo("default");
  assert.equal(manager.activeStore().getInfo().copies.folder, target);
  await manager.activeStore().copies.idle();
  manager.deleteCompany(second.id, "Beispiel Zwei");
  assert.equal(fs.readdirSync(target).length, 2, "copies of a deleted company stay");
});

test("a damaged settings file is reported instead of ignored", (t) => {
  const store = openStore(t);
  fs.writeFileSync(path.join(store.directory, "snapshot-copies.json"), "{\"folder\": 7}");
  store.close();
  assert.match(openStore(t, store.directory).getInfo().copies.error, /neu auswählen/);
});
