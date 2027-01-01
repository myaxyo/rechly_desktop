import { app, safeStorage } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseStore, type SecretCodec } from "./databaseStore";
import { ProfileManager } from "./profileManager";
import { hasUserDataDirOverride } from "./singleInstance";
import type { SnapshotCopies } from "./snapshotCopies";
import type { AiSettings, StoreData } from "./types";
import { T } from "./i18n";

function requireSecretStorage(): void {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === "linux" &&
      safeStorage.getSelectedStorageBackend() === "basic_text")
  )
    throw new Error(
      T("Der sichere Schlüsselspeicher des Betriebssystems ist nicht verfügbar. Bitte entsperren Sie den Schlüsselbund oder verwenden Sie lokale KI ohne API-Schlüssel."),
    );
}

const secrets: SecretCodec = {
  encrypt(value) {
    requireSecretStorage();
    return safeStorage.encryptString(value).toString("base64");
  },
  decrypt(value) {
    requireSecretStorage();
    return safeStorage.decryptString(Buffer.from(value, "base64"));
  },
};

const rootDir = app.getPath("userData");

/** Company master-data name of the legacy vault, without creating anything. */
function peekLegacyCompanyName(): string | undefined {
  const candidates = [path.join(rootDir, "rechly.sqlite")];
  try {
    const pointer = JSON.parse(
      fs.readFileSync(path.join(rootDir, "storage-location.json"), "utf8"),
    );
    if (typeof pointer.file === "string")
      candidates.unshift(path.join(rootDir, path.basename(pointer.file)));
  } catch {
    /* No pointer: the default filename candidate above applies. */
  }
  if (!candidates.some((file) => fs.existsSync(file))) return undefined;
  const probe = new DatabaseStore(rootDir, secrets);
  try {
    probe.initialize();
    return probe.get("company")?.name || undefined;
  } finally {
    probe.close();
  }
}

/**
 * Owns the active company's store. Every other module must go through the
 * delegating `store` below so no one keeps a stale DatabaseStore reference
 * after a company switch.
 */
export const profileManager = new ProfileManager(rootDir, {
  createStore: (directory) => new DatabaseStore(directory, secrets),
  disabled: hasUserDataDirOverride,
  defaultName: peekLegacyCompanyName,
});

/** Delegating facade with the DatabaseStore surface main.ts already uses. */
class ActiveStore {
  private get impl(): DatabaseStore {
    return profileManager.activeStore();
  }
  get file(): string {
    return this.impl.file;
  }
  get directory(): string {
    return this.impl.directory;
  }
  get copies(): SnapshotCopies {
    return this.impl.copies;
  }
  get backupDirectory(): string {
    return this.impl.backupDirectory;
  }
  initialize(): void {
    profileManager.ensureRegistry();
    this.impl.initialize();
  }
  close(): void {
    profileManager.closeActive();
  }
  getVaultPath(): string {
    return this.impl.getVaultPath();
  }
  getInfo() {
    return this.impl.getInfo();
  }
  getAll(): StoreData {
    return this.impl.getAll();
  }
  get<K extends keyof StoreData>(key: K): StoreData[K] | null {
    return this.impl.get(key);
  }
  set<K extends keyof StoreData>(key: K, value: StoreData[K]): boolean {
    return this.impl.set(key, value);
  }
  transaction<T>(mutate: (draft: StoreData) => T): T {
    return this.impl.transaction(mutate);
  }
  getAiSettings(): AiSettings {
    return this.impl.getAiSettings();
  }
  saveAiSettings(settings: Partial<AiSettings>): AiSettings {
    return this.impl.saveAiSettings(settings);
  }
  exportBackup(target: string, password: string): Promise<void> {
    return this.impl.exportBackup(target, password);
  }
  readSnapshot(file: string): StoreData {
    return this.impl.readSnapshot(file);
  }
  recover(data: StoreData): void {
    this.impl.recover(data);
  }
  restore(data: StoreData): void {
    this.impl.restore(data);
  }
  snapshot(reason: "daily" | "before-restore", destination?: string): string {
    return this.impl.snapshot(reason, destination);
  }
}

const store = new ActiveStore();
export default store;
