import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { atomicWrite } from "./backupCrypto";
import type { DatabaseStore } from "./databaseStore";
import { T } from "./i18n";
import type { CompanyDeleteInfo, CompanyDeleteResult } from "./types";

/**
 * Multi-company ("Firmen") registry. Each company owns a fully separate data
 * folder below the root userData directory. The legacy data stays in place as
 * profile "default" with relativeDir "." and is never moved or rewritten, so
 * downgrading keeps opening the default company's vault.
 */

export interface CompanyProfile {
  id: string;
  name: string;
  relativeDir: string;
  createdAt: string;
  lastOpenedAt: string;
  color?: string;
}

export interface CompanyRegistry {
  version: 1;
  activeProfileId: string;
  profiles: CompanyProfile[];
}

export interface CompaniesState {
  profiles: CompanyProfile[];
  activeProfileId: string;
  active: CompanyProfile;
  /** True when started with --user-data-dir: single company, no switching. */
  disabled: boolean;
}

export interface ProfileManagerOptions {
  createStore: (directory: string) => DatabaseStore;
  /** Explicit --user-data-dir launch: that folder is the only company. */
  disabled?: boolean;
  /** Company master-data name used when bootstrapping the default profile. */
  defaultName?: string | (() => string | undefined);
  now?: () => Date;
  /** Test hook: hex suffix for new profile ids. */
  idSuffix?: () => string;
}

export const PROFILE_COLORS = [
  "#2563eb",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#db2777",
  "#0891b2",
] as const;

const ID_PATTERN = /^(default|prof-[a-f0-9]{8,64})$/;
const REL_DIR_PATTERN = /^(\.|profiles\/prof-[a-f0-9]{8,64})$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
export const DEFAULT_PROFILE_ID = "default";
export const DEFAULT_COMPANY_NAME = "Meine Firma";

export function validateCompanyName(raw: unknown): string {
  if (typeof raw !== "string")
    throw new Error(T("Bitte geben Sie einen Firmennamen an."));
  const name = raw.trim();
  if (name.length < 1 || name.length > 80)
    throw new Error(T("Der Firmenname muss 1 bis 80 Zeichen lang sein."));
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name))
    throw new Error(T("Der Firmenname enthält ungültige Zeichen."));
  return name;
}

/** Filename-safe slug for backup files, e.g. "Müller GmbH" -> "Mueller_GmbH". */
export function companySlug(name: string): string {
  const slug = name
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/Ä/g, "Ae")
    .replace(/Ö/g, "Oe")
    .replace(/Ü/g, "Ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40)
    .replace(/_+$/g, "");
  return slug || "Firma";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseTimestamp(value: unknown): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
    throw new Error(T("Ungültiges Datum in profiles.json."));
  return value;
}

/** Strictly validate registry JSON; throws on anything unexpected. */
export function validateRegistry(raw: unknown): CompanyRegistry {
  if (!isRecord(raw)) throw new Error(T("profiles.json ist ungültig."));
  if (raw.version !== 1) throw new Error(T("Unbekannte profiles.json-Version."));
  if (typeof raw.activeProfileId !== "string" || !ID_PATTERN.test(raw.activeProfileId))
    throw new Error(T("Ungültige aktive Firma in profiles.json."));
  if (!Array.isArray(raw.profiles) || raw.profiles.length === 0 || raw.profiles.length > 500)
    throw new Error(T("profiles.json enthält keine gültige Firmenliste."));
  const profiles: CompanyProfile[] = [];
  const ids = new Set<string>();
  const dirs = new Set<string>();
  for (const entry of raw.profiles) {
    if (!isRecord(entry)) throw new Error(T("Ungültiger Firmeneintrag in profiles.json."));
    const id = entry.id;
    if (typeof id !== "string" || !ID_PATTERN.test(id))
      throw new Error(T("Ungültige Firmenkennung in profiles.json."));
    const relativeDir = entry.relativeDir;
    if (typeof relativeDir !== "string" || !REL_DIR_PATTERN.test(relativeDir))
      throw new Error(T("Ungültiger Firmenordner in profiles.json."));
    // The default company is pinned to the root; every other company's folder
    // name must be exactly its id, so an entry cannot point anywhere else.
    if (id === DEFAULT_PROFILE_ID && relativeDir !== ".")
      throw new Error(T("Die Standardfirma muss im Hauptordner liegen."));
    if (id !== DEFAULT_PROFILE_ID && relativeDir !== `profiles/${id}`)
      throw new Error(T("Firmenordner passt nicht zur Firmenkennung."));
    if (ids.has(id) || dirs.has(relativeDir))
      throw new Error(T("Doppelte Firma in profiles.json."));
    ids.add(id);
    dirs.add(relativeDir);
    const profile: CompanyProfile = {
      id,
      name: validateCompanyName(entry.name),
      relativeDir,
      createdAt: parseTimestamp(entry.createdAt),
      lastOpenedAt: parseTimestamp(entry.lastOpenedAt),
    };
    if (entry.color !== undefined) {
      if (typeof entry.color !== "string" || !COLOR_PATTERN.test(entry.color))
        throw new Error(T("Ungültige Firmenfarbe in profiles.json."));
      profile.color = entry.color;
    }
    profiles.push(profile);
  }
  if (!ids.has(DEFAULT_PROFILE_ID))
    throw new Error(T("Die Standardfirma fehlt in profiles.json."));
  if (!ids.has(raw.activeProfileId))
    throw new Error(T("Die aktive Firma fehlt in profiles.json."));
  return { version: 1, activeProfileId: raw.activeProfileId, profiles };
}

export class ProfileManager {
  readonly registryFile: string;
  private registry: CompanyRegistry | null = null;
  private active: DatabaseStore | null = null;
  /** Set when a corrupt registry was set aside during this session. */
  corruptBackupFile = "";

  constructor(
    readonly rootDir: string,
    private readonly options: ProfileManagerOptions,
  ) {
    this.registryFile = path.join(rootDir, "profiles.json");
  }

  get disabled(): boolean {
    return Boolean(this.options.disabled);
  }

  private now(): string {
    return (this.options.now ? this.options.now() : new Date()).toISOString();
  }

  private defaultProfile(): CompanyProfile {
    let hint: string | undefined;
    try {
      hint =
        typeof this.options.defaultName === "function"
          ? this.options.defaultName()
          : this.options.defaultName;
    } catch {
      hint = undefined;
    }
    let name = DEFAULT_COMPANY_NAME;
    if (hint) {
      try {
        name = validateCompanyName(hint);
      } catch {
        name = DEFAULT_COMPANY_NAME;
      }
    }
    const at = this.now();
    return {
      id: DEFAULT_PROFILE_ID,
      name,
      relativeDir: ".",
      createdAt: at,
      lastOpenedAt: at,
      color: PROFILE_COLORS[0],
    };
  }

  private freshRegistry(): CompanyRegistry {
    return {
      version: 1,
      activeProfileId: DEFAULT_PROFILE_ID,
      profiles: [this.defaultProfile()],
    };
  }

  private persist(registry: CompanyRegistry): void {
    fs.mkdirSync(this.rootDir, { recursive: true, mode: 0o700 });
    atomicWrite(
      this.registryFile,
      Buffer.from(JSON.stringify(registry, null, 2) + "\n", "utf8"),
    );
    this.registry = validateRegistry(structuredClone(registry));
  }

  /**
   * Load profiles.json; create it for legacy installs without touching any
   * existing data file. Corrupt files are preserved as
   * profiles.json.corrupt-<timestamp> and the default company is used.
   */
  ensureRegistry(): CompanyRegistry {
    if (this.registry) return this.registry;
    if (this.disabled) {
      // --user-data-dir: behave exactly like before, write nothing new.
      this.registry = this.freshRegistry();
      return this.registry;
    }
    if (!fs.existsSync(this.registryFile)) {
      const registry = this.freshRegistry();
      for (const profile of registry.profiles) this.resolveDir(profile);
      this.persist(registry);
      return this.registry!;
    }
    try {
      const text = fs.readFileSync(this.registryFile, "utf8");
      const registry = validateRegistry(JSON.parse(text));
      for (const profile of registry.profiles) this.resolveDir(profile);
      this.registry = registry;
      return registry;
    } catch {
      const stamp = this.now().replace(/[:.]/g, "-");
      this.corruptBackupFile = path.join(
        this.rootDir,
        `profiles.json.corrupt-${stamp}`,
      );
      try {
        fs.copyFileSync(this.registryFile, this.corruptBackupFile);
      } catch {
        this.corruptBackupFile = "";
      }
      const registry = this.freshRegistry();
      this.persist(registry);
      return this.registry!;
    }
  }

  /**
   * Resolve a profile's folder and prove it stays inside the root.
   * Rejects symlinked company folders and any path escaping the root.
   */
  resolveDir(profile: CompanyProfile): string {
    if (!REL_DIR_PATTERN.test(profile.relativeDir))
      throw new Error(T("Ungültiger Firmenordner."));
    const root = path.resolve(this.rootDir);
    const resolved = path.resolve(root, profile.relativeDir);
    const inside = path.relative(root, resolved);
    if (
      profile.relativeDir === "."
        ? resolved !== root
        : inside.startsWith("..") || path.isAbsolute(inside) || inside === ""
    )
      throw new Error(T("Der Firmenordner liegt außerhalb des Datenordners."));
    if (fs.existsSync(resolved)) {
      if (fs.lstatSync(resolved).isSymbolicLink())
        throw new Error(T("Der Firmenordner darf keine Verknüpfung sein."));
      const realRoot = fs.realpathSync(root);
      const realResolved = fs.realpathSync(resolved);
      const realInside = path.relative(realRoot, realResolved);
      if (
        realResolved !== realRoot &&
        (realInside.startsWith("..") || path.isAbsolute(realInside))
      )
        throw new Error(T("Der Firmenordner liegt außerhalb des Datenordners."));
    }
    return resolved;
  }

  list(): CompaniesState {
    const registry = this.ensureRegistry();
    const active = registry.profiles.find(
      (p) => p.id === registry.activeProfileId,
    )!;
    return {
      profiles: structuredClone(registry.profiles),
      activeProfileId: registry.activeProfileId,
      active: structuredClone(active),
      disabled: this.disabled,
    };
  }

  activeProfile(): CompanyProfile {
    return this.list().active;
  }

  /** The one store every caller must go through; swapped on company switch. */
  activeStore(): DatabaseStore {
    if (!this.active) {
      const profile = this.activeProfile();
      this.active = this.options.createStore(this.resolveDir(profile));
    }
    return this.active;
  }

  /** Active store only if it was already created (no side effects). */
  peekStore(): DatabaseStore | null {
    return this.active;
  }

  private assertEnabled(): void {
    if (this.disabled)
      throw new Error(
        T("Gestartet mit --user-data-dir – Firmenwechsel ist hier deaktiviert."),
      );
  }

  /** Create a new empty company folder + registry entry. Does not switch. */
  createCompany(rawName: unknown): CompanyProfile {
    this.assertEnabled();
    const name = validateCompanyName(rawName);
    const registry = this.ensureRegistry();
    const suffix = (this.options.idSuffix
      ? this.options.idSuffix()
      : randomBytes(8).toString("hex")
    ).toLowerCase();
    if (!/^[a-f0-9]{8,64}$/.test(suffix))
      throw new Error(T("Firmenkennung konnte nicht erstellt werden."));
    const id = `prof-${suffix}`;
    if (registry.profiles.some((p) => p.id === id))
      throw new Error(T("Firmenkennung konnte nicht erstellt werden."));
    const at = this.now();
    const profile: CompanyProfile = {
      id,
      name,
      relativeDir: `profiles/${id}`,
      createdAt: at,
      lastOpenedAt: at,
      color: PROFILE_COLORS[registry.profiles.length % PROFILE_COLORS.length],
    };
    const directory = this.resolveDir(profile);
    fs.mkdirSync(path.join(this.rootDir, "profiles"), {
      recursive: true,
      mode: 0o700,
    });
    fs.mkdirSync(directory, { recursive: false, mode: 0o700 });
    if (process.platform !== "win32") {
      try {
        fs.chmodSync(directory, 0o700);
      } catch {
        /* Best effort on filesystems without POSIX modes. */
      }
    }
    try {
      this.persist({
        ...registry,
        profiles: [...registry.profiles, profile],
      });
    } catch (error) {
      try {
        fs.rmdirSync(directory);
      } catch {
        /* Keep the empty folder rather than losing track of it silently. */
      }
      throw error;
    }
    return structuredClone(profile);
  }

  renameCompany(id: unknown, rawName: unknown): CompanyProfile {
    this.assertEnabled();
    const name = validateCompanyName(rawName);
    const registry = this.ensureRegistry();
    const profile = registry.profiles.find((p) => p.id === id);
    if (!profile) throw new Error(T("Firma nicht gefunden."));
    const updated = { ...profile, name };
    this.persist({
      ...registry,
      profiles: registry.profiles.map((p) => (p.id === id ? updated : p)),
    });
    return structuredClone(updated);
  }

  /**
   * Option A, in-process switch: open + verify the target store first, then
   * persist the registry, then close the old store and swap. If the target
   * fails to open, the previous company stays active and untouched.
   */
  switchTo(id: unknown): CompanyProfile {
    this.assertEnabled();
    const registry = this.ensureRegistry();
    const target = registry.profiles.find((p) => p.id === id);
    if (!target) throw new Error(T("Firma nicht gefunden."));
    if (target.id === registry.activeProfileId) return this.activeProfile();
    const directory = this.resolveDir(target);
    const next = this.options.createStore(directory);
    try {
      next.initialize();
    } catch (error) {
      try {
        next.close();
      } catch {
        /* The target never opened; keep the original error. */
      }
      throw error;
    }
    const updated = { ...target, lastOpenedAt: this.now() };
    try {
      this.persist({
        version: 1,
        activeProfileId: target.id,
        profiles: registry.profiles.map((p) =>
          p.id === target.id ? updated : p,
        ),
      });
    } catch (error) {
      try {
        next.close();
      } catch {
        /* Registry unchanged; keep the original error. */
      }
      throw error;
    }
    const previous = this.active;
    this.active = next;
    previous?.close();
    return structuredClone(updated);
  }

  /** Folder for the safety copies written before a company is deleted. */
  get deletedBackupDirectory(): string {
    return path.join(this.rootDir, "deleted-companies");
  }

  /** The company that takes over when the active one is deleted. */
  private fallbackFor(registry: CompanyRegistry, id: string): CompanyProfile | null {
    const others = registry.profiles.filter((p) => p.id !== id);
    if (others.length === 0) return null;
    return [...others].sort((a, b) =>
      b.lastOpenedAt.localeCompare(a.lastOpenedAt),
    )[0];
  }

  private deleteBlocker(registry: CompanyRegistry, profile: CompanyProfile): string {
    if (this.disabled)
      return T("Gestartet mit --user-data-dir – Firmenwechsel ist hier deaktiviert.");
    if (registry.profiles.length <= 1)
      return T("Die letzte Firma kann nicht gelöscht werden.");
    if (profile.id === DEFAULT_PROFILE_ID)
      return T("Die erste Firma (Hauptordner) kann nicht gelöscht werden. Legen Sie bei Bedarf eine neue Firma an und löschen Sie stattdessen eine andere.");
    return "";
  }

  /** Read-only look at a company's data. Never creates files in a missing folder. */
  private readCounts(profile: CompanyProfile): CompanyDeleteInfo["counts"] {
    const read = (store: DatabaseStore) => {
      const data = store.getAll();
      return {
        invoices: data.invoices?.length ?? 0,
        offers: data.offers?.length ?? 0,
        clients: data.clients?.length ?? 0,
        expenses: data.expenses?.length ?? 0,
      };
    };
    try {
      if (profile.id === this.ensureRegistry().activeProfileId && this.active)
        return read(this.active);
      const directory = this.resolveDir(profile);
      if (!fs.existsSync(directory)) return null;
      const probe = this.options.createStore(directory);
      try {
        probe.initialize();
        return read(probe);
      } finally {
        probe.close();
      }
    } catch {
      return null;
    }
  }

  describeDeletion(id: unknown): CompanyDeleteInfo {
    const registry = this.ensureRegistry();
    const profile = registry.profiles.find((p) => p.id === id);
    if (!profile) throw new Error(T("Firma nicht gefunden."));
    const isActive = profile.id === registry.activeProfileId;
    const reason = this.deleteBlocker(registry, profile);
    return {
      profile: structuredClone(profile),
      isActive,
      deletable: reason === "",
      reason,
      counts: this.readCounts(profile),
      runningTimer: false,
      fallback: isActive
        ? structuredClone(this.fallbackFor(registry, profile.id))
        : null,
      backupDirectory: this.deletedBackupDirectory,
    };
  }

  /**
   * Write a safety copy outside the company folder: a verified SQLite
   * snapshot, or (if the database cannot be opened) a copy of the whole folder.
   */
  private backupBeforeDelete(profile: CompanyProfile, directory: string): string {
    fs.mkdirSync(this.deletedBackupDirectory, { recursive: true, mode: 0o700 });
    const stamp = this.now().replace(/[:.]/g, "-");
    const base = `${companySlug(profile.name)}_${stamp}`;
    const isActive = profile.id === this.ensureRegistry().activeProfileId;
    const target = path.join(this.deletedBackupDirectory, `${base}.sqlite`);
    const store = isActive && this.active ? this.active : this.options.createStore(directory);
    try {
      store.initialize();
      store.snapshot("before-restore", target);
      return target;
    } catch {
      // Unreadable database: keep the raw folder instead of losing it.
      const copy = path.join(this.deletedBackupDirectory, base);
      fs.cpSync(directory, copy, { recursive: true });
      return copy;
    } finally {
      if (store !== this.active) store.close();
    }
  }

  /**
   * Delete a company's whole data folder. Requires the exact company name,
   * writes a safety copy first, refuses the first (root-folder) company and the
   * last remaining company, and moves to another company before removing the
   * active one. The registry is updated before the folder is removed so it can
   * never point at a half-deleted folder.
   */
  deleteCompany(id: unknown, typedName: unknown): CompanyDeleteResult {
    this.assertEnabled();
    const registry = this.ensureRegistry();
    const profile = registry.profiles.find((p) => p.id === id);
    if (!profile) throw new Error(T("Firma nicht gefunden."));
    const blocker = this.deleteBlocker(registry, profile);
    if (blocker) throw new Error(blocker);
    if (typeof typedName !== "string" || typedName.trim() !== profile.name)
      throw new Error(
        T("Der eingegebene Name stimmt nicht mit dem Firmennamen überein."),
      );
    const directory = this.resolveDir(profile);
    const backupPath = fs.existsSync(directory)
      ? this.backupBeforeDelete(profile, directory)
      : "";

    const wasActive = profile.id === registry.activeProfileId;
    if (wasActive) {
      const fallback = this.fallbackFor(registry, profile.id)!;
      // Opens + verifies the new company first; on failure nothing changes.
      this.switchTo(fallback.id);
    }
    const current = this.ensureRegistry();
    this.persist({
      ...current,
      profiles: current.profiles.filter((p) => p.id !== profile.id),
    });

    let warning: string | undefined;
    try {
      if (fs.existsSync(directory))
        fs.rmSync(directory, { recursive: true, force: true });
    } catch (error) {
      warning = T("Die Firma wurde entfernt, der Ordner konnte aber nicht vollständig gelöscht werden: {0}", [
        error instanceof Error ? error.message : String(error),
      ]);
    }
    return {
      success: true,
      deleted: structuredClone(profile),
      active: this.activeProfile(),
      switched: wasActive,
      backupPath,
      ...(warning ? { warning } : {}),
    };
  }

  closeActive(): void {
    this.active?.close();
    this.active = null;
  }
}
