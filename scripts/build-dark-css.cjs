#!/usr/bin/env node
/**
 * Generates ui/dark-generated.css: the dark appearance for every hard-coded light colour in the
 * app's own CSS files and in inline style="" attributes of ui/app.js and ui/index.html.
 *
 * Run `npm run build:dark-css` after changing colours in ui/*.css or inline styles.
 * tests/appearance.test.cjs fails when the committed file is out of date.
 *
 * Rules:
 * - Only screen media: printed documents and PDF exports never change.
 * - Documents stay on white paper (print sheet, settings preview, dunning letter).
 * - Light backgrounds become dark surfaces, dark text becomes light text, light borders dark lines.
 *   Coloured fills (buttons, badges) and light text on them are left alone.
 * - Every rule that sets a colour is replayed in its original order (unchanged values included),
 *   with the original specificity, so the light cascade keeps working in dark mode.
 * - Hand-written exceptions live in ui/dark.css (loaded after this file).
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const UI = path.join(__dirname, "..", "ui");
/** Windows checkouts may use CRLF; the output must not depend on it. */
const readUi = (file) => fs.readFileSync(path.join(UI, file), "utf8").replace(/\r\n/g, "\n");
const OUT = path.join(UI, "dark-generated.css");
const CSS_FILES = ["app.css", "tokens.css", "workspace.css", "business.css", "storage.css", "worklog.css", "calendar.css", "compliance.css", "companies.css", "settings.css"];
const INLINE_SOURCES = ["app.js", "index.html"];
const ROOT = ':where(html[data-theme="dark"])';
/** Everything inside these stays as printed. */
const PAPER = [".print-sheet", ".settings-preview-scaler", "#onboarding"];
// :where() keeps the original specificity, so state rules (:hover, .active) still win as before.
const PAPER_NOT = `:where(:not(${PAPER.map((p) => `${p} *`).join(", ")}))`;

// ─── Colour helpers ──────────────────────────────────────────────────────

function parseColor(value) {
  const v = value.trim().toLowerCase();
  let m = v.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let hex = m[1];
    if (hex.length === 3 || hex.length === 4) hex = hex.split("").map((c) => c + c).join("");
    if (hex.length !== 6 && hex.length !== 8) return null;
    const n = (i) => parseInt(hex.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: hex.length === 8 ? n(6) / 255 : 1 };
  }
  if (v === "white") return { r: 255, g: 255, b: 255, a: 1 };
  if (v === "black") return { r: 0, g: 0, b: 0, a: 1 };
  m = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/);
  if (m) {
    const alpha = m[4] === undefined ? 1 : m[4].endsWith("%") ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a: alpha };
  }
  return null;
}

function toHsl({ r, g, b }) {
  const rr = r / 255, gg = g / 255, bb = b / 255;
  const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rr) h = (gg - bb) / d + (gg < bb ? 6 : 0);
    else if (max === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
    h *= 60;
  }
  return { h, s: s * 100, l: l * 100 };
}

function hslString({ h, s, l }, a = 1) {
  const r = (x) => Math.round(x * 10) / 10;
  return a < 1 ? `hsl(${r(h)} ${r(s)}% ${r(l)}% / ${r(a)})` : `hsl(${r(h)} ${r(s)}% ${r(l)}%)`;
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
/** Neutral greys get the slate-blue tint of the web dark palette (#161c26, #263145). */
const tint = (hsl) => (hsl.s < 14 || hsl.l > 96 ? { h: 218, s: 24 } : { h: hsl.h, s: Math.min(hsl.s, 45) });

/** Dark counterpart for a colour used as `kind` (bg | text | border), or null to keep it. */
function darkColor(value, kind) {
  const c = parseColor(value);
  if (!c || c.a === 0) return null;
  const hsl = toHsl(c);
  if (kind === "bg") {
    if (hsl.l < 80) return null;
    const { h, s } = tint(hsl);
    return hslString({ h, s, l: clamp(12 + (100 - hsl.l) * 0.55, 12, 24) }, c.a);
  }
  if (kind === "text") {
    if (hsl.l > 62) return null;
    return hslString({ h: hsl.h, s: Math.min(hsl.s, 70), l: clamp(100 - hsl.l, 68, 90) }, c.a);
  }
  if (kind === "border") {
    if (hsl.l < 70) return null;
    const { h, s } = tint(hsl);
    return hslString({ h, s: Math.min(s, 30), l: clamp(21 + (100 - hsl.l) * 0.35, 21, 32) }, c.a);
  }
  return null;
}

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bwhite\b/g;

function kindOf(prop) {
  if (prop === "background" || prop === "background-color") return "bg";
  if (prop === "color" || prop === "fill" || prop === "caret-color") return "text";
  if (/^(border(-(top|right|bottom|left))?(-color)?|outline(-color)?)$/.test(prop)) return "border";
  return null;
}

/** New value for one declaration, or null when nothing changes. */
function darkValue(prop, value) {
  const kind = kindOf(prop);
  if (!kind) return null;
  if (kind === "bg" && /url\(/i.test(value)) return null; // gradients: each light stop is mapped
  let changed = false;
  const next = value.replace(COLOR_RE, (match) => {
    const dark = darkColor(match, kind);
    if (!dark) return match;
    changed = true;
    return dark;
  });
  return changed ? next : null;
}

// ─── CSS files ────────────────────────────────────────────────────────────

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** Flat list of { media, selector, decls } from a stylesheet (handles nested @media). */
function parseRules(css, media = null, out = []) {
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) break;
    const head = css.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    const body = css.slice(open + 1, j - 1);
    if (head.startsWith("@media")) parseRules(body, head, out);
    else if (head.startsWith("@")) { /* keyframes, font-face: skip */ }
    else out.push({ media, selector: head, decls: body });
    i = j;
  }
  return out;
}

function addNot(selector) {
  // Keep pseudo-elements last: ".a::placeholder" → ".a:not(...)::placeholder"
  const m = selector.match(/^(.*?)(::[a-z-]+(\([^)]*\))?)$/i);
  return m ? `${m[1]}${PAPER_NOT}${m[2]}` : `${selector}${PAPER_NOT}`;
}

function darkSelector(selector) {
  return selector.split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    if (s === ":root" || s === "html") return 'html[data-theme="dark"]';
    if (s === "body" || s.startsWith("body")) return `${ROOT} ${s}`;
    return `${ROOT} ${addNot(s)}`;
  }).join(",\n");
}

function isPaperRule(rule) {
  return (rule.media && /\bprint\b/.test(rule.media)) || PAPER.some((p) => rule.selector.includes(p));
}

function cssFileRules(file) {
  const css = stripComments(readUi(file));
  const blocks = [];
  for (const rule of parseRules(css)) {
    if (isPaperRule(rule)) continue;
    const decls = [];
    for (const raw of rule.decls.split(";")) {
      const idx = raw.indexOf(":");
      if (idx < 0) continue;
      const prop = raw.slice(0, idx).trim().toLowerCase();
      let value = raw.slice(idx + 1).trim();
      const important = /!important\s*$/i.test(value);
      value = value.replace(/!important\s*$/i, "").trim();
      if (prop.startsWith("--") || !kindOf(prop)) continue; // variables: dark values are set by hand in tokens.css
      const next = darkValue(prop, value);
      decls.push(`  ${prop}: ${next || value}${important ? " !important" : ""};`);
    }
    if (decls.length) {
      const media = rule.media && !/^@media\s+screen\b/.test(rule.media) ? rule.media.replace(/^@media\s*/, "") : null;
      blocks.push({ media, text: `${darkSelector(rule.selector)} {\n${decls.join("\n")}\n}` });
    }
  }
  return blocks;
}

// ─── Inline styles ────────────────────────────────────────────────────────

/** Every distinct "prop:value" with a literal colour inside style="…" attributes. */
function inlineDeclarations(source) {
  const found = new Map();
  const attr = /style="([^"]*)"/g;
  let m;
  while ((m = attr.exec(source))) {
    for (const raw of m[1].split(";")) {
      const idx = raw.indexOf(":");
      if (idx < 0) continue;
      const prop = raw.slice(0, idx).trim().toLowerCase();
      const value = raw.slice(idx + 1).trim();
      if (!/^[a-z-]+$/.test(prop) || value.includes("${")) continue;
      const next = darkValue(prop, value);
      if (!next) continue;
      // The exact text as written, with and without the space after the colon.
      const written = raw.trim();
      found.set(written, { prop, value: next });
    }
  }
  return found;
}

function inlineBlocks() {
  const all = new Map();
  for (const file of INLINE_SOURCES) {
    for (const [written, decl] of inlineDeclarations(readUi(file))) all.set(written, decl);
  }
  const blocks = [];
  for (const [written, { prop, value }] of [...all.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const q = written.replace(/"/g, '\\"');
    // Anchored at the start or after ";"/" " so "color:" never matches "background-color:".
    const selectors = [`[style^="${q}"]`, `[style*=";${q}"]`, `[style*=" ${q}"]`].map((s) => `${ROOT} ${s}${PAPER_NOT}`);
    blocks.push({ media: null, text: `${selectors.join(",\n")} {\n  ${prop}: ${value} !important;\n}` });
  }
  return blocks;
}

// ─── Output ───────────────────────────────────────────────────────────────

function build() {
  const blocks = [];
  for (const file of CSS_FILES) {
    const fileBlocks = cssFileRules(file);
    if (fileBlocks.length) blocks.push({ media: null, text: `/* ${file} */` }, ...fileBlocks);
  }
  blocks.push({ media: null, text: "/* inline styles (app.js, index.html) */" }, ...inlineBlocks());
  const body = blocks.map(({ media, text }) => media ? `@media ${media} {\n${text.replace(/^/gm, "  ")}\n}` : text).join("\n\n");
  return `/* Generated by scripts/build-dark-css.cjs. Do not edit; put exceptions in ui/dark.css. */\n@media screen {\n\n${body}\n\n}\n`;
}

if (require.main === module) {
  const css = build();
  if (process.argv.includes("--check")) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8").replace(/\r\n/g, "\n") : "";
    if (current !== css) {
      console.error("ui/dark-generated.css is out of date. Run: npm run build:dark-css");
      process.exit(1);
    }
  } else {
    fs.writeFileSync(OUT, css);
    console.log(`Wrote ${path.relative(process.cwd(), OUT)} (${css.length} bytes)`);
  }
}

module.exports = { build, darkColor, darkValue, parseColor };
