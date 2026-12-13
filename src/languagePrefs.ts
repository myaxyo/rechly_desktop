/**
 * Stores the interface and document language for this installation in
 * <userData>/rechly-language.json. The setting belongs to the device, not to a
 * company vault, so it survives company switches and vault restores.
 * German is the default for both until the user picks another language.
 */
import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { activeLanguages, normalizeLanguage, setActiveLanguages, type LanguageSettings } from "./i18n";

const FILE_NAME = "rechly-language.json";

function prefsPath(): string {
    return path.join(app.getPath("userData"), FILE_NAME);
}

export function parseLanguageSettings(raw: unknown): LanguageSettings {
    const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    return { ui: normalizeLanguage(value.ui), document: normalizeLanguage(value.document) };
}

/** Read the stored languages (German when the file is missing or unreadable) and activate them. */
export function loadLanguageSettings(): LanguageSettings {
    let settings: LanguageSettings = { ui: "de", document: "de" };
    try {
        settings = parseLanguageSettings(JSON.parse(fs.readFileSync(prefsPath(), "utf8")));
    } catch {
        // First start or unreadable file: keep German.
    }
    setActiveLanguages(settings);
    return settings;
}

/** Validate, store and activate a language change. Unknown values fall back to German. */
export function saveLanguageSettings(patch: unknown): LanguageSettings {
    const input = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : {};
    const current = activeLanguages();
    const next: LanguageSettings = {
        ui: input.ui === undefined ? current.ui : normalizeLanguage(input.ui),
        document: input.document === undefined ? current.document : normalizeLanguage(input.document),
    };
    const file = prefsPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
    fs.renameSync(tmp, file);
    setActiveLanguages(next);
    return next;
}
