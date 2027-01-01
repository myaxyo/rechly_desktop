import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { atomicWrite } from "./backupCrypto";
import { T } from "./i18n";

/**
 * Copies the finished recovery snapshots of one company to a second folder that the user
 * chose, for example on a network drive. Everything in that folder is read and written
 * asynchronously, one file at a time, so a slow or missing drive never holds up the app.
 *
 * The choice belongs to this computer, not to the business data: it lives next to the
 * database and is not part of a backup.
 */

/** Snapshots kept per kind, in the local folder and in the second folder. */
export const SNAPSHOTS_TO_KEEP = { daily: 7, "before-restore": 3 } as const;
const SNAPSHOT_NAME = /^(daily|before-restore)-\d{4}-\d{2}-\d{2}[0-9a-zA-Z-]*\.sqlite$/;
const COPY_FOLDER_NAME = /^Rechly-Kopien-[a-f0-9]{8}$/;
const TEMPORARY_COPY = /^\.rechly-.+\.sqlite\.tmp$/;

type Failure = "unreachable" | "folderMissing" | "denied" | "full" | "timeout" | "incomplete" | "settings" | "other";

interface Settings {
  /** Chosen folder; empty when switched off. */
  folder: string;
  /** Own folder inside it, so that companies and computers can share one place. */
  copyFolderName: string;
  lastSuccess?: { at: string; newest: string };
  lastError?: { at: string; failure: Failure; detail: string };
}

export interface SnapshotCopyStatus {
  folder: string;
  copyFolder: string;
  running: boolean;
  lastSuccess: { at: string; newest: string } | null;
  error: string;
  errorAt: string;
}

class CopyError extends Error {
  constructor(readonly failure: Failure, detail = "") {
    super(detail);
  }
}

function failureOf(error: unknown): { failure: Failure; detail: string } {
  if (error instanceof CopyError) return { failure: error.failure, detail: error.message };
  const code = (error as NodeJS.ErrnoException)?.code || "";
  const detail = error instanceof Error ? error.message : String(error);
  if (["EACCES", "EPERM", "EROFS"].includes(code)) return { failure: "denied", detail };
  if (["ENOSPC", "EDQUOT"].includes(code)) return { failure: "full", detail };
  if (["ENOENT", "ENOTDIR", "ENODEV", "ENXIO", "EIO", "ESTALE", "EHOSTDOWN", "EHOSTUNREACH", "ENETUNREACH", "ENOTCONN", "ETIMEDOUT"].includes(code))
    return { failure: "unreachable", detail };
  return { failure: "other", detail };
}

function failureText(failure: Failure, detail: string): string {
  switch (failure) {
    case "unreachable": return T("Der Ordner ist nicht erreichbar.");
    case "folderMissing": return T("Der Kopienordner wurde nicht gefunden. Ist das Laufwerk verbunden? Sonst wählen Sie den Ordner bitte neu aus.");
    case "denied": return T("Rechly darf in diesen Ordner nicht schreiben.");
    case "full": return T("Auf dem Laufwerk ist nicht genug Platz.");
    case "timeout": return T("Der Ordner antwortet nicht.");
    case "incomplete": return T("Eine Kopie war unvollständig und wurde verworfen.");
    case "settings": return T("Die Einstellung für den zweiten Ordner ist unlesbar. Bitte den Ordner neu auswählen.");
    default: return T("Die Kopie ist fehlgeschlagen: {0}", [detail]);
  }
}

/** File system calls that have not returned yet, for all companies opened in this session. */
const openRequests = new Set<Promise<unknown>>();
function track(work: Promise<unknown>): void {
  const done = () => { openRequests.delete(entry); };
  const entry: Promise<unknown> = work.then(done, done);
  openRequests.add(entry);
}
/** True while a drive has not answered; Node would wait for it before the process can end. */
export function copiesInProgress(): boolean {
  return openRequests.size > 0;
}

const isInside = (folder: string, parent: string): boolean => {
  const relative = path.relative(parent, folder);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

/** The names to keep: the newest of each kind (the names start with the date). */
function namesToKeep(names: string[]): Set<string> {
  return new Set(
    (Object.keys(SNAPSHOTS_TO_KEEP) as (keyof typeof SNAPSHOTS_TO_KEEP)[]).flatMap((kind) =>
      names.filter((n) => n.startsWith(kind + "-")).sort().reverse().slice(0, SNAPSHOTS_TO_KEEP[kind]),
    ),
  );
}

export class SnapshotCopies {
  private readonly settingsFile: string;
  private readonly files: typeof fs.promises;
  private readonly timeoutMs: number;
  private readonly copyTimeoutMs: number;
  private loaded: Settings | null = null;
  private pass: Promise<void> | null = null;
  /** A call that the drive has not answered; no further one is made until it returns. */
  private unanswered: Promise<unknown> | null = null;
  private again = false;
  private generation = 0;

  constructor(
    private readonly directory: string,
    private readonly snapshotDirectory: string,
    options: { files?: typeof fs.promises; timeoutMs?: number; copyTimeoutMs?: number } = {},
  ) {
    this.settingsFile = path.join(directory, "snapshot-copies.json");
    this.files = options.files ?? fs.promises;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    // One whole snapshot; a large one may take minutes on a slow drive.
    this.copyTimeoutMs = options.copyTimeoutMs ?? 20 * 60_000;
  }

  private settings(): Settings {
    if (this.loaded) return this.loaded;
    const none = (): Settings => ({ folder: "", copyFolderName: `Rechly-Kopien-${randomBytes(4).toString("hex")}` });
    if (!fs.existsSync(this.settingsFile)) return (this.loaded = none());
    try {
      const raw = JSON.parse(fs.readFileSync(this.settingsFile, "utf8")) as Partial<Settings>;
      if (typeof raw.folder !== "string" || (raw.folder && !path.isAbsolute(raw.folder)) || !COPY_FOLDER_NAME.test(raw.copyFolderName ?? ""))
        throw new Error("unexpected content");
      this.loaded = { folder: raw.folder, copyFolderName: raw.copyFolderName! };
      if (typeof raw.lastSuccess?.at === "string") this.loaded.lastSuccess = { at: raw.lastSuccess.at, newest: String(raw.lastSuccess.newest ?? "") };
      if (typeof raw.lastError?.at === "string") this.loaded.lastError = { at: raw.lastError.at, failure: raw.lastError.failure, detail: String(raw.lastError.detail ?? "") };
    } catch (error) {
      this.loaded = { ...none(), lastError: { at: new Date().toISOString(), failure: "settings", detail: String(error) } };
    }
    return this.loaded;
  }

  private save(settings: Settings): void {
    this.loaded = settings;
    atomicWrite(this.settingsFile, Buffer.from(JSON.stringify(settings, null, 2) + "\n", "utf8"));
  }

  status(): SnapshotCopyStatus {
    const { folder, copyFolderName, lastSuccess, lastError } = this.settings();
    return {
      folder,
      copyFolder: folder ? path.join(folder, copyFolderName) : "",
      running: this.pass !== null,
      lastSuccess: lastSuccess ?? null,
      error: lastError ? failureText(lastError.failure, lastError.detail) : "",
      errorAt: lastError?.at ?? "",
    };
  }

  /** Uses `folder` from now on and starts with the snapshots that exist already. */
  async choose(folder: string): Promise<void> {
    // The user picks another place: do not wait for the old one.
    this.stop();
    this.unanswered = null;
    try {
      const chosen = await this.checkFolder(folder);
      this.save({ folder: chosen, copyFolderName: this.settings().copyFolderName });
    } finally {
      // With the new folder, or with the old one when the new one was refused.
      this.start();
    }
  }

  /** The folder as picked, when it can hold the copies; throws the reason when it cannot. */
  private async checkFolder(folder: string): Promise<string> {
    const chosen = path.resolve(folder);
    let real: string;
    try {
      if (!(await this.inTime(() => this.files.stat(chosen))).isDirectory()) throw new CopyError("unreachable");
      // Links are only followed for the check below. Some virtual drives on Windows cannot do that.
      real = await this.inTime(() => this.files.realpath(chosen).catch(() => chosen));
    } catch (error) {
      const { failure, detail } = failureOf(error);
      throw new Error(failureText(failure, detail));
    }
    // A company below "profiles" shares the data folder with the other companies.
    const own = await this.files.realpath(this.directory);
    const dataFolder = path.basename(path.dirname(own)) === "profiles" ? path.dirname(path.dirname(own)) : own;
    if (isInside(real, dataFolder))
      throw new Error(T("Hier liegen bereits die Daten von Rechly. Bitte wählen Sie einen anderen Ordner, am besten auf einem anderen Laufwerk."));
    return chosen;
  }

  /** Switches the copies off. Existing copies stay where they are. */
  remove(): void {
    this.stop();
    this.save({ folder: "", copyFolderName: this.settings().copyFolderName });
  }

  /** Brings the second folder up to date in the background. Never throws and never waits. */
  start(): void {
    if (!this.settings().folder) return;
    if (this.pass) {
      this.again = true;
      return;
    }
    const generation = this.generation;
    const work = this.update(generation);
    track(work);
    const pass: Promise<void> = work
      .then(
        (newest) => this.report(generation, { lastSuccess: { at: new Date().toISOString(), newest }, lastError: undefined }),
        (error) => this.report(generation, { lastError: { at: new Date().toISOString(), ...failureOf(error) } }),
      )
      .then(() => {
        if (this.pass !== pass) return;
        this.pass = null;
        if (!this.again) return;
        this.again = false;
        this.start();
      });
    this.pass = pass;
  }

  /** No further file is started; used when the company is closed or the folder changes. */
  stop(): void {
    this.generation++;
    this.again = false;
    this.pass = null;
  }

  /** Resolves when nothing is running any more. */
  async idle(): Promise<void> {
    while (this.pass) await this.pass;
  }

  private report(generation: number, outcome: Pick<Settings, "lastSuccess" | "lastError">): void {
    if (generation !== this.generation) return;
    try {
      this.save({ ...this.settings(), ...outcome });
    } catch {
      /* The status stays visible in this session; a full local disk is reported by saving itself. */
    }
  }

  private async inTime<R>(request: () => Promise<R>, limitMs = this.timeoutMs): Promise<R> {
    if (this.unanswered) throw new CopyError("timeout");
    const work = request();
    track(work);
    const answered = () => { if (this.unanswered === waiting) this.unanswered = null; };
    const waiting = work.then(answered, answered);
    this.unanswered = waiting;
    let timer: NodeJS.Timeout;
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new CopyError("timeout")), limitMs);
    });
    try {
      return await Promise.race([work, limit]);
    } finally {
      clearTimeout(timer!);
    }
  }

  private async update(generation: number): Promise<string> {
    const stopped = () => generation !== this.generation;
    const { folder, copyFolderName, lastSuccess } = this.settings();
    const target = path.join(folder, copyFolderName);
    // Let the caller finish first; a store that is only opened for a look is closed by then.
    await Promise.resolve();
    if (stopped()) return "";
    const existing = await this.inTime(() => this.openFolder(folder, target, Boolean(lastSuccess)));
    const local = (await this.files.readdir(this.snapshotDirectory).catch((error) => {
      if (error?.code === "ENOENT") return [] as string[];
      throw error;
    })).filter((n) => SNAPSHOT_NAME.test(n));
    const copied = existing.filter((n) => SNAPSHOT_NAME.test(n));
    const keep = namesToKeep([...new Set([...local, ...copied])]);
    for (const name of local.sort().reverse()) {
      if (stopped()) return "";
      if (keep.has(name) && !copied.includes(name)) await this.inTime(() => this.copy(name, target), this.copyTimeoutMs);
    }
    for (const name of existing) {
      if (stopped()) return "";
      // Only files that Rechly itself wrote there, never anything else in the folder.
      if (TEMPORARY_COPY.test(name) || (SNAPSHOT_NAME.test(name) && !keep.has(name)))
        await this.files.unlink(path.join(target, name)).catch(() => undefined);
    }
    return [...keep].sort((a, b) => a.replace(/^\D+/, "").localeCompare(b.replace(/^\D+/, ""))).at(-1) ?? "";
  }

  /** Lists the own folder. It is created once; if it is gone later, the drive is probably not connected. */
  private async openFolder(folder: string, target: string, usedBefore: boolean): Promise<string[]> {
    await this.files.readdir(folder);
    try {
      return await this.files.readdir(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      if (usedBefore) throw new CopyError("folderMissing");
      await this.files.mkdir(target, { mode: 0o700 });
      return [];
    }
  }

  private async copy(name: string, target: string): Promise<void> {
    const source = path.join(this.snapshotDirectory, name);
    const temporary = path.join(target, `.rechly-${randomBytes(4).toString("hex")}-${name}.tmp`);
    try {
      const { size } = await this.files.stat(source);
      await this.files.copyFile(source, temporary);
      const handle = await this.files.open(temporary, "r+");
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
      if ((await this.files.stat(temporary)).size !== size) throw new CopyError("incomplete");
      await this.files.rename(temporary, path.join(target, name));
    } catch (error) {
      await this.files.unlink(temporary).catch(() => undefined);
      throw error;
    }
  }
}
