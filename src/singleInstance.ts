// This module must load before the vault: two processes must not write stale snapshots
// of the same local store. Electron scopes the lock to the user-data directory.
import { app } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";

const profileOverride = app.commandLine.getSwitchValue("user-data-dir");
/** With an explicit --user-data-dir that folder stays the only company. */
export const hasUserDataDirOverride = Boolean(profileOverride);
if (profileOverride) {
    fs.mkdirSync(profileOverride, { recursive: true });
    app.setPath("userData", profileOverride);
} else if (!app.isPackaged && process.env.RECHLY_TEST_APPDATA_DIR) {
    // Unpackaged test runs only: Electron ignores $HOME/%APPDATA% for the
    // default userData on macOS and Windows, so E2E tests that need the normal
    // (multi-company) launch point it at a sandbox here. Switching stays on.
    const sandboxed = path.join(process.env.RECHLY_TEST_APPDATA_DIR, app.getName());
    fs.mkdirSync(sandboxed, { recursive: true });
    app.setPath("userData", sandboxed);
}
if (!app.requestSingleInstanceLock()) app.exit(0);
