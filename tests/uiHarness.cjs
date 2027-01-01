"use strict";

/**
 * Loads the shipped renderer scripts (ui/icons.js + ui/rowMenu.js + ui/i18n-en.js + ui/i18n.js + ui/decimal.js + ui/documentStyle.js + ui/priceMode.js + ui/skonto.js + ui/zeroVat.js + ui/taxReports.js + ui/listTools.js + ui/insights.js + ui/motion.js + ui/palette.js + ui/app.js) into an
 * isolated VM context with a minimal DOM stub, so unit tests can render the
 * real invoice/offer templates without starting Electron.
 */
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const uiDir = path.join(__dirname, "../ui");

function loadUi() {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        id,
        style: {},
        innerHTML: "",
        value: "",
        dataset: {},
        addEventListener() {},
        setAttribute() {},
        focus() {},
        classList: { add() {}, remove() {}, toggle() {} },
        querySelector() { return null; },
        querySelectorAll() { return []; },
      });
    }
    return elements.get(id);
  };
  const document = {
    getElementById: element,
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement: (tag) => element(`__${tag}-${elements.size}`),
    addEventListener() {},
    body: { classList: { add() {}, remove() {} } },
  };
  const window = { addEventListener() {}, document };
  window.window = window;
  const ctx = { window, document, console, setTimeout, clearTimeout, navigator: {} };
  vm.createContext(ctx);
  for (const file of ["icons.js", "rowMenu.js", "i18n-en.js", "i18n.js", "decimal.js", "documentStyle.js", "priceMode.js", "skonto.js", "zeroVat.js", "taxReports.js", "listTools.js", "insights.js", "motion.js", "palette.js", "app.js"]) {
    vm.runInContext(fs.readFileSync(path.join(uiDir, file), "utf8"), ctx, { filename: file });
  }

  const qrCalls = [];
  window.rechly = {
    getInvoicePaymentQr: async (id) => {
      qrCalls.push(id);
      return "data:image/png;base64,iVBORw0KGgo=";
    },
  };

  /** Run code inside the renderer's global scope (sees top-level let/const). */
  function run(code, input) {
    ctx.__input = input;
    try {
      return vm.runInContext(code, ctx);
    } finally {
      delete ctx.__input;
    }
  }

  /**
   * Render a document exactly like the preview/PDF export does.
   * @param {{kind?: 'invoice'|'offer', doc: object, company?: object, clients?: object[], template?: string}} options
   */
  async function renderDocument({ kind = "invoice", doc, company = {}, clients = [], template = "classic" }) {
    const store = {
      company: { invoice_template: template, ...company },
      clients,
      invoices: kind === "invoice" ? [doc] : [],
      offers: kind === "offer" ? [doc] : [],
      products: [],
      expenses: [],
    };
    store.company.invoice_template = template;
    run("currentStore = __input", store);
    qrCalls.length = 0;
    await ctx.previewDocument(kind, doc.id);
    return element("print-sheet-content").innerHTML;
  }

  return { ctx, run, element, renderDocument, qrCalls };
}

/** Collapse markup to visible text (roughly what innerText shows). */
function textOf(html) {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t\r\f\v]+/g, " ");
}

module.exports = { loadUi, textOf };
