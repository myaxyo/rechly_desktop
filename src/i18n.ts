/**
 * Main-process access to the shared i18n runtime in ui/i18n.js.
 *
 * Strings are written in German and wrapped in T() (interface language) or
 * DT() (printed-document language); ui/i18n-en.js holds the English texts.
 * This module has no Electron dependency so domain modules and their unit
 * tests can use it. The language preference file lives in languagePrefs.ts.
 */
import path from "node:path";

export type Language = "de" | "en";
export interface LanguageSettings {
    ui: Language;
    document: Language;
}
type Params = ReadonlyArray<unknown> | Record<string, unknown>;
interface I18nRuntime {
    T(text: string, params?: Params): string;
    DT(text: string, params?: Params): string;
    setLanguages(languages: Partial<{ ui: string; document: string }>): void;
    normalizeLanguage(value: unknown): Language;
    readonly uiLanguage: Language;
    readonly documentLanguage: Language;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const runtime: I18nRuntime = require(path.join(__dirname, "..", "ui", "i18n.js"));

/** Translate an interface string (menus, dialogs, error messages). */
export function T(text: string, params?: Params): string {
    return runtime.T(text, params);
}

/** Translate a string that ends up in a printed document or its file name. */
export function DT(text: string, params?: Params): string {
    return runtime.DT(text, params);
}

export function normalizeLanguage(value: unknown): Language {
    return runtime.normalizeLanguage(value);
}

export function setActiveLanguages(languages: Partial<LanguageSettings>): void {
    runtime.setLanguages(languages);
}

export function activeLanguages(): LanguageSettings {
    return { ui: runtime.uiLanguage, document: runtime.documentLanguage };
}
