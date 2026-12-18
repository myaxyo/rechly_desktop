"use strict";
// "Rechnungsdesign" options from Rechly Web: accent colour, closing texts and the
// payment term in days. Defaults must leave existing documents unchanged; custom
// values must reach every template, stay escaped and follow the document language.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const style = require("../ui/documentStyle.js");
const { normalizeDocumentOptions, dueDateFor } = require("../out/documentStyle.js");
const { getDefaultStore } = require("../out/storeDefaults.js");
const { validateStore } = require("../out/storageValidation.js");
const { loadUi, textOf } = require("./uiHarness.cjs");

const company = {
  name: "Musterfirma GmbH",
  address_line1: "Musterstraße 1",
  postal_code: "12345",
  city: "Musterstadt",
  bank_iban: "DE89370400440532013000",
  vat_id: "DE123456789",
  payment_terms_default: "Zahlbar innerhalb von 30 Tagen ohne Abzug.",
};
const client = { id: "client-1", name: "Beispielkunde AG", city: "Beispielstadt" };
const invoice = {
  id: "inv-1",
  invoice_number: "RE-2026-0042",
  client_id: "client-1",
  issue_date: "2026-12-17",
  due_date: "2027-01-16",
  status: "sent",
  items: [{ description: "Beratung", quantity: 1, price: 100, tax_rate_percent: 19 }],
  subtotal: 100,
  total_vat: 19,
  total_gross: 119,
};
const creditNote = { ...invoice, id: "inv-2", invoice_number: "GS-2026-0001", document_type: "credit_note" };
const offer = { ...invoice, id: "off-1", offer_number: "AN-2026-0007", valid_until: "2027-01-17", status: "draft" };
const TEMPLATES = ["classic", "modern", "minimal"];

async function render({ kind = "invoice", doc = invoice, comp = company, template = "classic", language = "de" } = {}) {
  const ui = loadUi();
  ui.run(`RechlyI18n.setLanguages({ ui: 'de', document: '${language}' })`);
  return ui.renderDocument({ kind, doc, company: comp, clients: [client], template });
}

describe("document style helpers", () => {
  it("offers only presets that are readable on white, with the old blue as default", () => {
    assert.equal(style.DEFAULT_ACCENT_COLOR, "#2563eb");
    assert.equal(style.ACCENT_PRESETS[0].hex, style.DEFAULT_ACCENT_COLOR);
    for (const preset of style.ACCENT_PRESETS) {
      assert.ok(style.contrastOnWhite(preset.hex) >= 4.5, preset.hex);
    }
  });

  it("refuses light or malformed colours and falls back to the default when printing", () => {
    assert.equal(style.isReadableAccent("#fde047"), false);
    assert.equal(style.isReadableAccent("#FFFFFF"), false);
    assert.equal(style.isReadableAccent("teal"), false);
    assert.equal(style.isReadableAccent(" #0E7490 "), true);
    assert.equal(style.resolveAccentColor({ accent_color: "#fde047" }), "#2563eb");
    assert.equal(style.resolveAccentColor({ accent_color: "#0E7490" }), "#0e7490");
    assert.equal(style.resolveAccentColor({}), "#2563eb");
    assert.equal(style.hasCustomAccent({ accent_color: "#2563EB" }), false);
  });

  it("reads payment days from the setting, then the terms text, then 14", () => {
    assert.equal(style.companyPaymentDays({ payment_days: 21, payment_terms_default: "Zahlbar innerhalb von 30 Tagen" }), 21);
    assert.equal(style.companyPaymentDays({ payment_terms_default: "Zahlbar innerhalb von 30 Tagen ohne Abzug." }), 30);
    assert.equal(style.companyPaymentDays({ payment_terms_default: "Sofort zahlbar ohne Abzug." }), 0);
    assert.equal(style.companyPaymentDays({ payment_terms_default: "Bitte bald zahlen." }), 14);
    assert.equal(style.companyPaymentDays(null), 14);
    assert.equal(style.documentPaymentDays("Zahlbar innerhalb von 7 Tagen", { payment_days: 30 }), 7);
    assert.equal(style.documentPaymentDays("", { payment_days: 30 }), 30);
    for (const bad of [-1, 366, 1.5, "abc", "", null]) assert.equal(style.normalizePaymentDays(bad), null, String(bad));
    assert.equal(style.normalizePaymentDays("0"), 0);
    assert.equal(style.normalizePaymentDays(" 365 "), 365);
  });

  it("rewrites only standard payment terms sentences", () => {
    assert.equal(style.standardPaymentTerms(30), "Zahlbar innerhalb von 30 Tagen ohne Abzug.");
    assert.equal(style.standardPaymentTerms(0), "Sofort zahlbar ohne Abzug.");
    for (const text of ["", "Zahlbar innerhalb von 14 Tagen ohne Abzug.", "Zahlbar innerhalb von 14 Tagen.", "Sofort zahlbar ohne Abzug."]) {
      assert.equal(style.isStandardPaymentTerms(text), true, text);
    }
    assert.equal(style.isStandardPaymentTerms("Zahlbar innerhalb von 10 Tagen mit 2 % Skonto, 30 Tage netto."), false);
  });

  it("adds calendar days without time zone shifts", () => {
    assert.equal(style.addIsoDays("2026-12-17", 14), "2026-12-31");
    assert.equal(style.addIsoDays("2026-12-17", 15), "2027-01-01");
    assert.equal(style.addIsoDays("2027-03-20", 14), "2027-04-03"); // across the DST change
    assert.equal(style.addIsoDays("2028-02-28", 1), "2028-02-29");
    assert.equal(style.localIsoDate(new Date(2026, 11, 17, 0, 30)), "2026-12-17");
  });
});

describe("accent colour in printed documents", () => {
  for (const template of TEMPLATES) {
    it(`${template}: the default colour prints exactly as before`, async () => {
      const plain = await render({ template });
      assert.equal(await render({ template, comp: { ...company, accent_color: "#2563eb" } }), plain);
      assert.equal(await render({ template, comp: { ...company, accent_color: "#fde047" } }), plain, "too light falls back");
    });

    it(`${template}: a custom colour reaches the document`, async () => {
      const html = await render({ template, comp: { ...company, accent_color: "#9f1239" } });
      assert.match(html, /#9f1239/);
      assert.doesNotMatch(html, /#2563eb/);
    });
  }

  it("modern: tints the payment box from the custom colour", async () => {
    const html = await render({ template: "modern", comp: { ...company, accent_color: "#0e7490" } });
    assert.match(html, /color-mix\(in srgb, #0e7490 8%, #ffffff\)/);
    assert.doesNotMatch(html, /#eff6ff/);
  });
});

describe("closing text", () => {
  const withClosing = {
    ...company,
    closing_text_invoice: "Vielen Dank!\nMax <b>Mustermann</b>",
    closing_text_offer: "Wir freuen uns auf Sie.",
  };

  for (const template of TEMPLATES) {
    it(`${template}: printed after the payment notes, escaped, per document type, never on credit notes`, async () => {
      const inv = await render({ template, comp: withClosing });
      assert.match(inv, /class="document-closing-text"[^>]*>Vielen Dank!<br>Max &lt;b&gt;Mustermann&lt;\/b&gt;<\/p>/);
      const text = textOf(inv);
      assert.ok(text.indexOf("Vielen Dank!") > text.indexOf("Zahlbar innerhalb von 30 Tagen"), "after the payment terms");
      assert.doesNotMatch(inv, /Wir freuen uns auf Sie/);

      const off = await render({ template, kind: "offer", doc: offer, comp: withClosing });
      assert.match(off, /Wir freuen uns auf Sie\./);
      assert.doesNotMatch(off, /Vielen Dank!/);

      const credit = await render({ template, doc: creditNote, comp: withClosing });
      assert.doesNotMatch(credit, /document-closing-text/);
    });

    it(`${template}: no closing text by default`, async () => {
      assert.doesNotMatch(await render({ template }), /document-closing-text/);
    });
  }

  it("translates the built-in suggestion for English documents and keeps own texts as written", async () => {
    const suggestion = { ...company, closing_text_invoice: "Vielen Dank für Ihren Auftrag.\nMit freundlichen Grüßen" };
    const en = await render({ comp: suggestion, language: "en" });
    assert.match(en, /Thank you for your order\.<br>Kind regards/);
    const own = await render({ comp: { ...company, closing_text_invoice: "Herzlichen Dank" }, language: "en" });
    assert.match(own, /Herzlichen Dank/);
  });

  it("prints a standard payment terms sentence with any number of days in English", async () => {
    const en = textOf(await render({ language: "en" }));
    assert.match(en, /Payable within 30 days without deduction\./);
    const custom = textOf(await render({ language: "en", comp: { ...company, payment_terms_default: "Zahlbar in 30 Tagen per Überweisung." } }));
    assert.match(custom, /Zahlbar in 30 Tagen per Überweisung\./);
  });
});

describe("saving the document options", () => {
  it("keeps valid values and drops empty ones and the default colour", () => {
    const out = normalizeDocumentOptions({
      name: "Musterfirma GmbH",
      accent_color: " #0E7490 ",
      closing_text_invoice: "  Danke\r\nMax  ",
      closing_text_offer: "   ",
      payment_days: 30,
      payment_terms_default: " Zahlbar innerhalb von 30 Tagen ohne Abzug. ",
    });
    assert.equal(out.accent_color, "#0e7490");
    assert.equal(out.closing_text_invoice, "Danke\nMax");
    assert.equal("closing_text_offer" in out, false);
    assert.equal(out.payment_days, 30);
    assert.equal(out.payment_terms_default, "Zahlbar innerhalb von 30 Tagen ohne Abzug.");
    assert.equal("accent_color" in normalizeDocumentOptions({ accent_color: "#2563EB" }), false);
    assert.equal("accent_color" in normalizeDocumentOptions({ accent_color: "" }), false);
  });

  it("refuses unreadable colours, bad day counts and overlong texts with a German message", () => {
    assert.throws(() => normalizeDocumentOptions({ accent_color: "#fde047" }), /zu hell/);
    assert.throws(() => normalizeDocumentOptions({ accent_color: "red" }), /#RRGGBB/);
    assert.throws(() => normalizeDocumentOptions({ payment_days: 400 }), /0 bis 365/);
    assert.throws(() => normalizeDocumentOptions({ payment_days: 2.5 }), /0 bis 365/);
    assert.throws(() => normalizeDocumentOptions({ closing_text_offer: "x".repeat(1001) }), /maximal 1000 Zeichen/);
    assert.throws(() => normalizeDocumentOptions({ closing_text_offer: 5 }), /muss Text sein/);
  });

  it("is accepted by the stored-data check and keeps old stores valid", () => {
    const store = getDefaultStore();
    store.company = { ...store.company, accent_color: "#0e7490", closing_text_invoice: "Danke", closing_text_offer: "Gern", payment_days: 30 };
    const validated = validateStore(store);
    assert.equal(validated.company.accent_color, "#0e7490");
    assert.equal(validated.company.payment_days, 30);
    const wrong = getDefaultStore();
    wrong.company.payment_days = "30";
    assert.throws(() => validateStore(wrong));
    assert.doesNotThrow(() => validateStore(getDefaultStore()));
  });

  it("computes the due date of new invoices from the terms or the company setting", () => {
    assert.equal(dueDateFor("2026-12-17", "", { payment_days: 30 }), "2027-01-16");
    assert.equal(dueDateFor("2026-12-17", "Zahlbar innerhalb von 7 Tagen.", { payment_days: 30 }), "2026-12-24");
    assert.equal(dueDateFor("2026-12-17", undefined, {}), "2026-12-31");
  });
});
