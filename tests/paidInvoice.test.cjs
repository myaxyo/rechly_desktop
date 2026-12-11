"use strict";
// A1: paid invoices must not ask for payment again in any PDF template.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi, textOf } = require("./uiHarness.cjs");
const { validateInvoice, stampPaymentDate } = require("../out/invoiceValidation");

const company = {
  name: "Muster Design Studio",
  legal_form: "Einzelunternehmen",
  address_line1: "Musterstraße 1",
  postal_code: "10115",
  city: "Berlin",
  bank_name: "Musterbank",
  bank_iban: "DE89370400440532013000",
  bank_bic: "COBADEFFXXX",
  show_payment_qr: true,
  payment_terms_default: "Zahlbar innerhalb von 14 Tagen ohne Abzug.",
};
const client = { id: "client-1", name: "Beispiel GmbH", address_line1: "Beispielweg 2", postal_code: "50667", city: "Köln", country: "DE" };
const baseInvoice = (patch = {}) => ({
  id: "inv-1",
  invoice_number: "RE-2026-001",
  client_id: "client-1",
  issue_date: "2026-12-01",
  due_date: "2026-12-15",
  status: "sent",
  payment_terms: "Zahlbar innerhalb von 14 Tagen ohne Abzug.",
  items: [{ description: "Beratung", quantity: 2, unit_of_measure: "Stunde", price: 100, tax_rate_percent: 19 }],
  subtotal: 200,
  total_vat: 38,
  total_gross: 238,
  ...patch,
});
const templates = ["classic", "modern", "minimal"];

describe("A1: paid invoices in all templates", () => {
  for (const template of templates) {
    it(`${template}: unpaid invoice still shows due date, payment request and GiroCode`, async () => {
      const ui = loadUi();
      const html = await ui.renderDocument({ doc: baseInvoice(), company, clients: [client], template });
      const text = textOf(html);
      assert.match(text, /15\.12\.2026/, "due date is printed");
      assert.doesNotMatch(text, /Bezahlt am|bereits bezahlt/);
      if (template === "classic") {
        assert.match(text, /Zahlbar bis/);
        assert.match(text, /Bitte überweisen Sie den Gesamtbetrag/);
      }
      assert.deepEqual(ui.qrCalls, ["inv-1"], "GiroCode requested for an open invoice");
      assert.match(html, /invoice-payment-qr/);
    });

    it(`${template}: paid invoice shows "Bezahlt am" and no payment request or GiroCode`, async () => {
      const ui = loadUi();
      const html = await ui.renderDocument({ doc: baseInvoice({ status: "paid", paid_at: "2026-12-05" }), company, clients: [client], template });
      const text = textOf(html);
      assert.match(text, /Bezahlt am:?\s*05\.12\.2026/i);
      assert.doesNotMatch(text, /Zahlbar bis/i);
      assert.doesNotMatch(text, /Bitte überweisen/);
      assert.doesNotMatch(text, /15\.12\.2026/, "due date is not printed");
      assert.match(text, /Diese Rechnung wurde bereits bezahlt – vielen Dank\./);
      assert.doesNotMatch(text, /Zahlbar innerhalb von 14 Tagen/, "built-in default terms are replaced");
      assert.deepEqual(ui.qrCalls, [], "no GiroCode for paid invoices");
      assert.doesNotMatch(html, /invoice-payment-qr/);
    });

    it(`${template}: paid invoice without stored date prints just "Bezahlt" and keeps custom terms (escaped)`, async () => {
      const ui = loadUi();
      const html = await ui.renderDocument({
        doc: baseInvoice({ status: "paid", payment_terms: "Bar bezahlt <b>vor Ort</b>." }),
        company,
        clients: [client],
        template,
      });
      const text = textOf(html);
      assert.match(text, /Bezahlt/);
      assert.doesNotMatch(text, /Bezahlt am/i);
      assert.doesNotMatch(text, /Zahlbar bis|Bitte überweisen/i);
      assert.match(html, /Bar bezahlt &lt;b&gt;vor Ort&lt;\/b&gt;\./);
      assert.doesNotMatch(text, /bereits bezahlt/);
    });

    it(`${template}: offers and credit notes are unchanged by the paid status`, async () => {
      const ui = loadUi();
      const offer = { id: "off-1", offer_number: "AN-2026-001", client_id: "client-1", issue_date: "2026-12-01", valid_until: "2026-12-31", status: "accepted", items: baseInvoice().items, subtotal: 200, total_vat: 38, total_gross: 238 };
      const offerText = textOf(await ui.renderDocument({ kind: "offer", doc: offer, company, clients: [client], template }));
      assert.match(offerText, /31\.12\.2026/);
      assert.doesNotMatch(offerText, /Bezahlt/);

      const credit = baseInvoice({ id: "cn-1", document_type: "credit_note", invoice_number: "GS-2026-001", status: "paid", paid_at: "2026-12-05", payment_terms: "Gutschrift zu Rechnung RE-2026-001." });
      const creditText = textOf(await ui.renderDocument({ doc: credit, company, clients: [client], template }));
      assert.doesNotMatch(creditText, /Bezahlt am|bereits bezahlt/);
      assert.match(creditText, /Gutschrift zu Rechnung RE-2026-001\./);
    });
  }
});

describe("A1: payment date is stored when an invoice becomes paid", () => {
  const clients = ["client-1"];
  it("stamps today's date on the transition to paid and keeps existing dates", () => {
    const stamped = stampPaymentDate({ status: "sent" }, baseInvoice({ status: "paid" }), "2026-12-05");
    assert.equal(stamped.paid_at, "2026-12-05");
    const kept = stampPaymentDate({ status: "paid" }, baseInvoice({ status: "paid", paid_at: "2026-11-30" }), "2026-12-05");
    assert.equal(kept.paid_at, "2026-11-30");
    const legacy = stampPaymentDate({ status: "paid" }, baseInvoice({ status: "paid" }), "2026-12-05");
    assert.equal(legacy.paid_at, undefined, "legacy paid invoices are not back-dated");
    const explicit = stampPaymentDate({ status: "sent" }, baseInvoice({ status: "paid", paid_at: "2026-12-02" }), "2026-12-05");
    assert.equal(explicit.paid_at, "2026-12-02");
  });

  it("validateInvoice keeps paid_at only while paid and rejects invalid dates", () => {
    assert.equal(validateInvoice(baseInvoice({ status: "paid", paid_at: "2026-12-05" }), [], clients).paid_at, "2026-12-05");
    assert.equal("paid_at" in validateInvoice(baseInvoice({ status: "sent", paid_at: "2026-12-05" }), [], clients), false);
    assert.throws(() => validateInvoice(baseInvoice({ status: "paid", paid_at: "05.12.2026" }), [], clients), /Zahlungsdatum/);
  });
});
