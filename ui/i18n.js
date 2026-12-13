/*
 * Rechly Desktop i18n runtime (renderer + main process).
 *
 * German is the source language: every UI string in the code is the German
 * text itself, wrapped in T('…') for the app interface or DT('…') for printed
 * documents (invoice, offer, credit note). The English dictionary in
 * ui/i18n-en.js maps those German strings to English. A string without an
 * entry falls back to German, so a missing translation never breaks the UI.
 *
 * Placeholders: T('Update v{0} verfügbar', [version]) or
 * T('{count} Rechnungen', { count: 3 }).
 *
 * Two independent languages:
 *   - uiLanguage:       app interface (menus, views, dialogs, messages)
 *   - documentLanguage: printed invoices/offers/credit notes and their PDF
 * Both default to German. The main process stores them in preferences.json in
 * the app's user data folder; the preload script hands them to the renderer.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) {
    root.RechlyI18n = api;
    root.T = api.T;
    root.DT = api.DT;
    /** Locale for dates and names shown in the interface (amounts keep the German format of the inputs). */
    root.uiLocale = () => api.locale(api.uiLanguage);
  }
})(typeof window !== "undefined" ? globalThis : null, function (root) {
  "use strict";

  const SUPPORTED = ["de", "en"];
  let dictionaries = { de: null, en: null };
  let uiLanguage = "de";
  let documentLanguage = "de";

  function normalizeLanguage(value) {
    const lang = String(value || "").trim().toLowerCase().slice(0, 2);
    return SUPPORTED.includes(lang) ? lang : "de";
  }

  function loadDictionary(lang) {
    if (lang === "de") return null;
    if (dictionaries[lang]) return dictionaries[lang];
    let dict = null;
    if (root && root.RECHLY_I18N_EN && lang === "en") dict = root.RECHLY_I18N_EN;
    else if (typeof require === "function") {
      try {
        dict = require("./i18n-en.js");
      } catch {
        dict = null;
      }
    }
    dictionaries[lang] = dict || {};
    return dictionaries[lang];
  }

  /** Normalise a German source string the same way the dictionary keys are written. */
  function keyOf(text) {
    return String(text).replace(/\s+/g, " ").trim();
  }

  function interpolate(text, params) {
    if (params == null) return text;
    return text.replace(/\{([A-Za-z0-9_]+)\}/g, (match, name) => {
      const value = Array.isArray(params) ? params[Number(name)] : params[name];
      return value === undefined || value === null ? match : String(value);
    });
  }

  function translateIn(lang, text, params) {
    if (text === undefined || text === null) return "";
    const source = String(text);
    let result = source;
    if (lang !== "de") {
      const dict = loadDictionary(lang);
      const hit = dict && dict[keyOf(source)];
      if (typeof hit === "string" && hit) {
        // Keep surrounding whitespace of the source (matters inside HTML text).
        const lead = source.match(/^\s*/)[0];
        const trail = source.match(/\s*$/)[0];
        result = lead + hit + (source.trim() ? trail : "");
      }
    }
    return interpolate(result, params);
  }

  /** Translate an interface string into the UI language. */
  function T(text, params) {
    return translateIn(uiLanguage, text, params);
  }

  /** Translate a printed-document string into the document language. */
  function DT(text, params) {
    return translateIn(documentLanguage, text, params);
  }

  function hasTranslation(lang, text) {
    if (normalizeLanguage(lang) === "de") return true;
    const dict = loadDictionary(normalizeLanguage(lang));
    return !!(dict && typeof dict[keyOf(text)] === "string");
  }

  function setLanguages({ ui, document: doc } = {}) {
    if (ui !== undefined) uiLanguage = normalizeLanguage(ui);
    if (doc !== undefined) documentLanguage = normalizeLanguage(doc);
  }

  /** BCP 47 locale for Intl APIs (dates, country names). Numbers stay German in inputs. */
  function locale(lang) {
    return normalizeLanguage(lang) === "en" ? "en-GB" : "de-DE";
  }

  const STATIC_ATTRIBUTES = ["placeholder", "title", "aria-label", "alt", "data-tooltip"];

  /**
   * Translate the static markup of a page (ui/index.html, ui/recovery.html)
   * once, before any user data is rendered into it. Text nodes and a few
   * attributes are matched against the dictionary as whole strings.
   */
  function translateStatic(doc) {
    if (!doc || uiLanguage === "de") return;
    if (doc.documentElement) doc.documentElement.setAttribute("lang", uiLanguage);
    if (doc.title) doc.title = T(doc.title);
    const rootNode = doc.body;
    if (!rootNode || typeof doc.createTreeWalker !== "function") return;
    const SHOW_TEXT = 4;
    const walker = doc.createTreeWalker(rootNode, SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const parent = node.parentElement;
      if (parent && (parent.closest("script,style,[data-i18n-skip]"))) continue;
      const value = node.nodeValue;
      if (!value || !value.trim()) continue;
      if (hasTranslation(uiLanguage, value)) node.nodeValue = T(value);
    }
    for (const el of rootNode.querySelectorAll("*")) {
      if (el.closest("[data-i18n-skip]")) continue;
      for (const attr of STATIC_ATTRIBUTES) {
        const value = el.getAttribute(attr);
        if (value && value.trim() && hasTranslation(uiLanguage, value)) el.setAttribute(attr, T(value));
      }
    }
  }

  // Renderer: the preload script exposes the stored languages.
  if (root && root.rechly && root.rechly.languages) {
    setLanguages(root.rechly.languages);
  }
  // Translate the static page markup before any other DOMContentLoaded handler
  // renders user data into it (this script is loaded first in <head>).
  if (root && root.document && typeof root.document.addEventListener === "function") {
    root.document.addEventListener("DOMContentLoaded", () => translateStatic(root.document), { once: true });
  }

  return {
    SUPPORTED,
    T,
    DT,
    keyOf,
    locale,
    hasTranslation,
    normalizeLanguage,
    setLanguages,
    translateStatic,
    get uiLanguage() {
      return uiLanguage;
    },
    get documentLanguage() {
      return documentLanguage;
    },
  };
});
