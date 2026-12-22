/**
 * Window size, position and appearance of this installation, in
 * <userData>/rechly-window.json. They belong to the device, not to a company vault.
 * With them the window opens where it was closed, and a dark appearance is dark from the
 * first frame (window background and native controls), not only once the page has loaded.
 */
import fs from "node:fs";
import path from "node:path";

export type Appearance = "light" | "dark" | "system";
export interface WindowBounds { width: number; height: number; x?: number; y?: number; }
export interface WindowPrefs { bounds: WindowBounds; maximized: boolean; appearance: Appearance; }
export interface DisplayArea { x: number; y: number; width: number; height: number; }

export const WINDOW_PREFS_FILE = "rechly-window.json";
export const DEFAULT_BOUNDS: WindowBounds = { width: 1320, height: 880 };
export const MIN_BOUNDS = { width: 980, height: 650 };

export function normalizeAppearance(value: unknown): Appearance {
    return value === "dark" || value === "system" ? value : "light";
}

const wholeNumber = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) ? Math.round(value) : undefined;

/**
 * Stored bounds that still make sense on the screens connected now. The size stays between
 * the minimum and the largest screen. The position is kept only while a usable part of the
 * title area (120 × 40 px) is on a screen; otherwise the window is centred again, so it can
 * never open off-screen after a monitor was unplugged.
 */
export function sanitizeBounds(raw: unknown, displays: DisplayArea[]): WindowBounds {
    const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const maxWidth = Math.max(MIN_BOUNDS.width, ...displays.map((d) => d.width));
    const maxHeight = Math.max(MIN_BOUNDS.height, ...displays.map((d) => d.height));
    const width = Math.min(maxWidth, Math.max(MIN_BOUNDS.width, wholeNumber(value.width) ?? DEFAULT_BOUNDS.width));
    const height = Math.min(maxHeight, Math.max(MIN_BOUNDS.height, wholeNumber(value.height) ?? DEFAULT_BOUNDS.height));
    const x = wholeNumber(value.x);
    const y = wholeNumber(value.y);
    if (x === undefined || y === undefined) return { width, height };
    const visible = displays.some((d) => {
        const overlapX = Math.min(x + width, d.x + d.width) - Math.max(x, d.x);
        const overlapY = Math.min(y + 40, d.y + d.height) - Math.max(y, d.y);
        return overlapX >= 120 && overlapY >= 40;
    });
    return visible ? { width, height, x, y } : { width, height };
}

export function parseWindowPrefs(raw: unknown, displays: DisplayArea[]): WindowPrefs {
    const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    return {
        bounds: sanitizeBounds(value.bounds, displays),
        maximized: value.maximized === true,
        appearance: normalizeAppearance(value.appearance),
    };
}

export function loadWindowPrefs(userDataDir: string, displays: DisplayArea[]): WindowPrefs {
    try {
        return parseWindowPrefs(JSON.parse(fs.readFileSync(path.join(userDataDir, WINDOW_PREFS_FILE), "utf8")), displays);
    } catch {
        // First start or unreadable file: default size, light appearance.
        return parseWindowPrefs({}, displays);
    }
}

/** Merge a change into the stored file. A failed write only loses the remembered window. */
export function saveWindowPrefs(userDataDir: string, patch: Partial<WindowPrefs>): void {
    const file = path.join(userDataDir, WINDOW_PREFS_FILE);
    let current: Record<string, unknown> = {};
    try {
        const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
        if (parsed && typeof parsed === "object") current = parsed as Record<string, unknown>;
    } catch {
        // Nothing stored yet.
    }
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify({ ...current, ...patch }, null, 2), "utf8");
        fs.renameSync(tmp, file);
    } catch {
        // Read-only profile folder: the window simply opens with its defaults next time.
    }
}

/** Window background before the page has painted: the page background of that appearance. */
export function windowBackground(appearance: Appearance, systemIsDark: boolean): string {
    return appearance === "dark" || (appearance === "system" && systemIsDark) ? "#10151c" : "#f5f6f8";
}
