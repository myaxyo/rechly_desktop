/* Window size, position and appearance kept per device (src/windowPrefs.ts). */
"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const prefs = require("../out/windowPrefs");

const SCREEN = [{ x: 0, y: 0, width: 1920, height: 1080 }];
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "rechly-window-"));

describe("window bounds", () => {
  it("falls back to the default size for missing or broken values", () => {
    assert.deepEqual(prefs.sanitizeBounds(undefined, SCREEN), prefs.DEFAULT_BOUNDS);
    assert.deepEqual(prefs.sanitizeBounds({ width: "wide", height: NaN }, SCREEN), prefs.DEFAULT_BOUNDS);
    assert.deepEqual(prefs.sanitizeBounds("x", SCREEN), prefs.DEFAULT_BOUNDS);
  });

  it("never opens smaller than the minimum or larger than the screen", () => {
    const small = prefs.sanitizeBounds({ width: 200, height: 100, x: 10, y: 10 }, SCREEN);
    assert.equal(small.width, prefs.MIN_BOUNDS.width);
    assert.equal(small.height, prefs.MIN_BOUNDS.height);
    const huge = prefs.sanitizeBounds({ width: 9000, height: 9000 }, SCREEN);
    assert.ok(huge.width <= 1920 && huge.height <= 1080);
  });

  it("keeps a position that is on a screen and drops one that is not", () => {
    assert.deepEqual(prefs.sanitizeBounds({ width: 1200, height: 800, x: 300, y: 120 }, SCREEN), { width: 1200, height: 800, x: 300, y: 120 });
    const gone = prefs.sanitizeBounds({ width: 1200, height: 800, x: 4000, y: 120 }, SCREEN);
    assert.equal(gone.x, undefined, "second monitor unplugged: the system places the window");
    assert.equal(gone.y, undefined);
    assert.equal(gone.width, 1200);
    const second = prefs.sanitizeBounds({ width: 1200, height: 800, x: 2100, y: 50 }, [...SCREEN, { x: 1920, y: 0, width: 1920, height: 1080 }]);
    assert.equal(second.x, 2100);
  });
});

describe("appearance", () => {
  it("accepts the three modes and nothing else", () => {
    assert.equal(prefs.normalizeAppearance("dark"), "dark");
    assert.equal(prefs.normalizeAppearance("system"), "system");
    assert.equal(prefs.normalizeAppearance("pink"), "light");
    assert.equal(prefs.normalizeAppearance(undefined), "light");
  });

  it("gives the window the page colour before the page has loaded", () => {
    const light = prefs.windowBackground("light", true);
    const dark = prefs.windowBackground("dark", false);
    assert.notEqual(light, dark);
    assert.equal(prefs.windowBackground("system", true), dark);
    assert.equal(prefs.windowBackground("system", false), light);
  });
});

describe("saved file", () => {
  it("starts with defaults when nothing was saved or the file is damaged", () => {
    const dir = tmp();
    assert.deepEqual(prefs.loadWindowPrefs(dir, SCREEN), { bounds: prefs.DEFAULT_BOUNDS, maximized: false, appearance: "light" });
    fs.writeFileSync(path.join(dir, prefs.WINDOW_PREFS_FILE), "{ not json");
    assert.deepEqual(prefs.loadWindowPrefs(dir, SCREEN), { bounds: prefs.DEFAULT_BOUNDS, maximized: false, appearance: "light" });
  });

  it("merges later changes instead of replacing the file", () => {
    const dir = tmp();
    prefs.saveWindowPrefs(dir, { bounds: { width: 1400, height: 900, x: 50, y: 60 }, maximized: true });
    prefs.saveWindowPrefs(dir, { appearance: "dark" });
    assert.deepEqual(prefs.loadWindowPrefs(dir, SCREEN), { bounds: { width: 1400, height: 900, x: 50, y: 60 }, maximized: true, appearance: "dark" });
    assert.deepEqual(fs.readdirSync(dir), [prefs.WINDOW_PREFS_FILE], "no temporary file is left behind");
  });

  it("does not throw when the folder cannot be written", () => {
    assert.doesNotThrow(() => prefs.saveWindowPrefs(path.join(tmp(), "missing", "deeper"), { appearance: "dark" }));
  });
});
