"use strict";
// English document language: printed invoices and quotes use English labels in every template.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi, textOf } = require("./uiHarness.cjs");

const company = {
  name: "Musterfirma GmbH",
  legal_form: "GmbH",
  address_line1: "Musterstraße 1",
  postal_code: "10115",
  city: "Berlin",
  bank_name: "Musterbank",
  bank_iban: "DE89370400440532013000",
  bank_bic: "COBADEFFXXX",
  vat_id: "DE123456789",
  tax_number: "12/345/67890",
  show_payment_qr: true,
};
const client = { id: "client-1", name: "Beispiel Ltd", address_line1: "1 Example Road", postal_code: "SW1A 1AA", city: "London", country: "GB" };
const invoice = {
  id: "inv-1",
  invoice_number: "RE-2026-001",
  client_id: "client-1",
  issue_date: "2026-12-01",
  due_date: "2026-12-15",
  delivery_date: "2026-12-01",
  status: "sent",
  payment_terms: "Zahlbar innerhalb von 14 Tagen ohne Abzug.",
  intro_text: "Sehr geehrte Damen und Herren, wir bedanken uns für Ihren Auftrag und stellen folgende Positionen in Rechnung:",
  items: [
    { description: "Beratung", quantity: 2, unit_of_measure: "Stunde", price: 100, tax_rate_percent: 19 },
    { description: "Lizenz", quantity: 1, unit_of_measure: "Pauschal", price: 50, tax_rate_percent: 19 },
  ],
  subtotal: 250,
  total_vat: 47.5,
  total_gross: 297.5,
};
const offer = { ...invoice, id: "off-1", offer_number: "AN-2026-001", valid_until: "2026-12-31", status: "draft", intro_text: "" };
const GERMAN_LABELS = /\b(Rechnungs?|Angebot|Datum|Menge|Zahlbar|Summe|Netto|Brutto|Bitte|Leistung|Gesamt|Betrag|Steuernr|USt|MwSt|Stunden?|Pauschal|Sehr geehrte)\b/;

async function render(kind, doc, template, documentLanguage) {
  const ui = loadUi();
  ui.run(`RechlyI18n.setLanguages({ ui: 'de', document: '${documentLanguage}' })`);
  const html = await ui.renderDocument({ kind, doc, company, clients: [client], template });
  // Only the printed sheet, not the (UI-language) preview toolbar.
  const start = html.indexOf("Musterfirma GmbH");
  // Screen-only notes above the sheet (locked invoice, payment reminders) are UI language too.
  const sheet = html.slice(start).replace(/<(p|div) class="no-print [^"]*"[^>]*>[\s\S]*?<\/\1>/g, "");
  return textOf(sheet);
}

describe("English document language", () => {
  for (const template of ["classic", "modern", "minimal"]) {
    it(`${template}: invoice is printed in English`, async () => {
      const text = await render("invoice", invoice, template, "en");
      assert.match(text, /INVOICE|Invoice/);
      assert.match(text, /Payable within 14 days without deduction\./);
      assert.match(text, /2 hours/);
      assert.match(text, /1 flat rate/);
      assert.match(text, /UNITED KINGDOM/);
      const leftover = text.replace(/Musterstraße|Musterfirma|Musterbank/g, "").match(GERMAN_LABELS);
      assert.equal(leftover, null, `German label left in English ${template} invoice: ${leftover && leftover[0]}`);
    });

    it(`${template}: quote is printed in English`, async () => {
      const text = await render("offer", offer, template, "en");
      assert.match(text, /QUOTE|Quote/);
      assert.doesNotMatch(text, /\bAngebot\b/);
    });

    it(`${template}: German stays the default document language`, async () => {
      const text = await render("invoice", invoice, template, "de");
      assert.match(text, /RECHNUNG|Rechnung/);
      assert.match(text, /Zahlbar innerhalb von 14 Tagen ohne Abzug\./);
      assert.match(text, /2 Stunde/);
      assert.doesNotMatch(text, /\bInvoice\b/);
    });
  }
});
