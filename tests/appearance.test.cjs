/* Light / dark / system appearance: generated dark CSS, paper stays light, switch logic. */
"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { build, darkColor, darkValue } = require("../scripts/build-dark-css.cjs");

const UI = path.join(__dirname, "..", "ui");
// Windows CI checks out with CRLF line endings.
const read = (file) => fs.readFileSync(path.join(UI, file), "utf8").replace(/\r\n/g, "\n");

describe("generated dark CSS", () => {
  const css = read("dark-generated.css");

  it("is up to date with the stylesheets (npm run build:dark-css)", () => {
    assert.equal(css, build());
  });

  it("only applies on screen, so printed documents and PDFs never change", () => {
    assert.match(css, /^\/\*[^\n]*\*\/\n@media screen \{\n/);
    assert.ok(css.trimEnd().endsWith("}"));
    assert.equal((css.match(/@media print/g) || []).length, 0);
  });

  it("never reaches into the print sheet or the document preview", () => {
    const selectors = css.split("\n").filter((line) => line.startsWith(':where(html[data-theme="dark"]) ') && !/^:where\(html\[data-theme="dark"\]\) body\b/.test(line));
    assert.ok(selectors.length > 100);
    for (const line of selectors) assert.ok(line.includes(":where(:not(.print-sheet *, .settings-preview-scaler *, #onboarding *))"), line);
    assert.ok(!/\.print-sheet\s*\{/.test(css));
  });

  it("maps light surfaces to dark ones and dark text to light text, keeping coloured fills", () => {
    const lightness = (hsl) => Number(hsl.match(/ ([\d.]+)%\)$/)[1]);
    assert.ok(lightness(darkColor("#ffffff", "bg")) <= 14);
    assert.ok(lightness(darkColor("#fffbeb", "bg")) <= 24);
    assert.ok(lightness(darkColor("#0f172a", "text")) >= 85);
    assert.ok(lightness(darkColor("#64748b", "text")) >= 68);
    assert.ok(lightness(darkColor("#e2e8f0", "border")) <= 32);
    assert.equal(darkColor("#059669", "bg"), null);
    assert.equal(darkColor("#ffffff", "text"), null);
    assert.equal(darkValue("box-shadow", "0 1px 2px #000"), null);
    assert.match(darkValue("border", "1px solid #e2e8f0"), /^1px solid hsl\(/);
    assert.match(darkValue("background", "linear-gradient(135deg, #eff6ff 0%, #ffffff 100%)"), /^linear-gradient\(135deg, hsl\([^)]*\) 0%, hsl\([^)]*\) 100%\)$/);
  });

  it("never matches background-color when only color is meant", () => {
    const blocks = css.split("/* inline styles")[1];
    assert.ok(blocks.includes('[style^="color:#64748b"]'));
    assert.ok(!/\[style\*="color:/.test(blocks));
  });
});

describe("page wiring", () => {
  const html = read("index.html");

  it("loads the dark styles last and the switch script in <head>", () => {
    const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(sheets.slice(-2), ["dark-generated.css", "dark.css"]);
    const head = html.split("</head>")[0];
    assert.ok(head.includes('<script src="appearance.js"></script>'));
  });

  it("restores the light colours inside the paper areas", () => {
    const dark = read("dark.css");
    for (const name of ["--text", "--text-muted", "--border", "--primary", "--bg-surface", "--rechly-ink", "--rechly-surface"]) {
      assert.match(dark, new RegExp(`\\.settings-preview-scaler \\{[^}]*${name}:`), name);
    }
    for (const name of ["--rechly-ink", "--rechly-surface", "--rechly-line"]) assert.match(read("tokens.css"), new RegExp(`html\\[data-theme="dark"\\] \\{[^}]*${name}:`), name);
  });
});

describe("appearance switch", () => {
  function load({ saved = null, systemDark = false } = {}) {
    const store = new Map(saved ? [["rechly.appearance", saved]] : []);
    const listeners = {};
    const media = { matches: systemDark, addEventListener: (type, fn) => { media.change = fn; } };
    const root = { dataset: {} };
    const sandbox = {
      localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
      document: { documentElement: root, getElementById: () => null, querySelectorAll: () => [], addEventListener: (type, fn) => { listeners[type] = fn; } },
      window: null,
    };
    sandbox.window = { matchMedia: () => media, addEventListener: () => {}, RechlyI18n: null };
    vm.createContext(sandbox);
    vm.runInContext(read("appearance.js"), sandbox);
    return { api: sandbox.window.RechlyAppearance, root, store, media };
  }

  it("starts light like the web app", () => {
    const { api, root } = load();
    assert.equal(api.get(), "light");
    assert.equal(root.dataset.theme, "light");
  });

  it("remembers dark and ignores unknown values", () => {
    const { api, root, store } = load();
    api.set("dark");
    assert.equal(root.dataset.theme, "dark");
    assert.equal(store.get("rechly.appearance"), "dark");
    api.set("purple");
    assert.equal(api.get(), "dark");
    assert.equal(load({ saved: "nonsense" }).api.get(), "light");
  });

  it("follows the operating system in System mode", () => {
    const { root, media } = load({ saved: "system", systemDark: true });
    assert.equal(root.dataset.theme, "dark");
    assert.equal(root.dataset.appearance, "system");
    media.matches = false;
    media.change();
    assert.equal(root.dataset.theme, "light");
  });
});
