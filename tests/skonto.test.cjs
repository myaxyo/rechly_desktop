"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const skonto = require("../ui/skonto.js");
const tax = require("../ui/taxReports.js");
const insights = require("../ui/insights.js");
const { loadUi, textOf } = require("./uiHarness.cjs");
const { validateInvoice, stampPaymentDate, applySkontoPayment } = require("../out/invoiceValidation");
const { assertInvoiceUpdateAllowed } = require("../out/invoiceRules");
const { generateXRechnungXML, generateZugferdXML } = require("../out/eRechnung");
const { parseInvoiceDraft } = require("../out/ai");
const { createRechlyBackupBundle, executeMigrationImport } = require("../out/migration");
const { getDefaultStore } = require("../out/storeDefaults");
const { validateStore } = require("../out/storageValidation");
const { projectReports } = require("../out/worklog");

const company = {
  name: "Musterfirma GmbH", address_line1: "Musterstraße 1", postal_code: "12345", city: "Musterstadt", country: "DE",
  email: "info@musterfirma.example", phone: "+49 30 1234567", vat_id: "DE123456789", tax_number: "21/123/45678",
  bank_name: "Musterbank", bank_iban: "DE89370400440532013000", bank_bic: "COBADEFFXXX",
};
const client = { id: "c1", name: "Beispiel AG", address_line1: "Beispielweg 2", postal_code: "50667", city: "Köln", country: "DE", email: "buchhaltung@beispiel.example" };
const invoice = (patch = {}) => ({
  id: "inv-1", invoice_number: "RE-2026-001", client_id: "c1", status: "sent",
  issue_date: "2026-12-22", due_date: "2027-01-21", payment_terms: "Zahlbar innerhalb von 30 Tagen.",
  items: [{ description: "Beratung", quantity: 10, unit_of_measure: "Stunde", price: 100, tax_rate_percent: 19 }],
  subtotal: 1000, total_vat: 190, total_gross: 1190, skonto_percent: 2, skonto_days: 10, ...patch,
});
const validate = (patch) => validateInvoice(invoice(patch), [], ["c1"]);
const SENTENCE = "2 % Skonto bei Zahlung bis 01.01.2027 (innerhalb von 10 Tagen): 23,80 € Abzug, Zahlbetrag 1.166,20 €.";
/** Amounts and percentages are printed with non-breaking spaces. */
const plain = (html) => textOf(html).replace(/\u00a0/g, " ");

describe("Skonto: amounts and dates", () => {
  it("counts the days from the invoice date and takes the percentage of the amount due", () => {
    assert.deepEqual(skonto.invoiceSkonto(invoice()), { percent: 2, days: 10, until: "2027-01-01", due: 1190, amount: 23.8, payable: 1166.2 });
    // 3 % of 33.50 is 1.005: rounded half up
    assert.equal(skonto.invoiceSkonto(invoice({ total_gross: 33.5, skonto_percent: 3 })).amount, 1.01);
  });
  it("leaves advance payments out", () => {
    const offer = skonto.invoiceSkonto(invoice({ prepayments: [{ date: "2026-12-01", amount: 190 }] }));
    assert.deepEqual([offer.due, offer.amount, offer.payable], [1000, 20, 980]);
    assert.equal(skonto.invoiceSkonto(invoice({ prepayments: [{ date: "2026-12-01", amount: 1190 }] })), null);
  });
  it("is never granted on credit notes, empty invoices or half-filled fields", () => {
    for (const patch of [{ document_type: "credit_note" }, { total_gross: 0 }, { skonto_days: undefined }, { skonto_percent: undefined }]) {
      assert.equal(skonto.invoiceSkonto(invoice(patch)), null);
    }
  });
});

describe("Skonto: checks when an invoice is saved", () => {
  it("keeps valid fields and removes empty ones", () => {
    const saved = validate();
    assert.deepEqual([saved.skonto_percent, saved.skonto_days], [2, 10]);
    assert.equal("skonto_percent" in validate({ skonto_percent: null, skonto_days: null }), false);
    const credit = validate({ document_type: "credit_note" });
    assert.equal("skonto_percent" in credit || "skonto_days" in credit, false);
  });
  it("refuses half-filled or impossible values", () => {
    assert.throws(() => validate({ skonto_days: null }), /beide Felder leer/);
    for (const percent of [0, -2, 100, 2.125, NaN, "2"]) assert.throws(() => validate({ skonto_percent: percent }), /Prozentsatz/);
    for (const days of [0, 1.5, 366, "10"]) assert.throws(() => validate({ skonto_days: days }), /ganze Zahl/);
    assert.throws(() => validate({ due_date: "2026-12-31" }), /nicht nach dem Fälligkeitsdatum/);
    assert.equal(validate({ due_date: "2027-01-01" }).skonto_days, 10, "the last day may be the due date");
  });
});

describe("Skonto: recording the payment", () => {
  const pay = (previous, patch, withSkonto) => {
    assertInvoiceUpdateAllowed(previous, { status: "paid", with_skonto: withSkonto, ...patch });
    const next = stampPaymentDate(previous, { ...previous, status: "paid", ...patch }, "2026-12-30");
    return applySkontoPayment(previous, validateInvoice(next, [], ["c1"]), withSkonto);
  };
  it("stores the deducted amount, calculated from the invoice, with the day of the payment", () => {
    const paid = pay(validate(), { paid_at: "2026-12-29" }, true);
    assert.deepEqual([paid.status, paid.paid_at, paid.skonto_taken, paid.total_gross], ["paid", "2026-12-29", 23.8, 1190]);
    const full = pay(validate(), {}, false);
    assert.equal(full.paid_at, "2026-12-30");
    assert.equal("skonto_taken" in full, false);
  });
  it("refuses it for an invoice without Skonto and for other changes to an issued invoice", () => {
    const without = validate({ skonto_percent: null, skonto_days: null });
    assert.throws(() => pay(without, {}, true), /gewährt kein Skonto/);
    const issued = validate();
    assert.throws(() => assertInvoiceUpdateAllowed(issued, { skonto_percent: 5 }), /unverändert/);
    assert.throws(() => assertInvoiceUpdateAllowed(issued, { status: "paid", skonto_taken: 500 }), /unverändert/);
    assert.throws(() => assertInvoiceUpdateAllowed(issued, { paid_at: "2026-12-29" }), /unverändert/);
    const paid = pay(issued, {}, true);
    assert.throws(() => assertInvoiceUpdateAllowed(paid, { with_skonto: false }), /unverändert/);
  });
  it("forgets the deduction when the payment is undone, and never keeps a made-up amount", () => {
    const paid = pay(validate(), {}, true);
    assert.equal("skonto_taken" in validateInvoice({ ...paid, status: "sent" }, [], ["c1"]), false);
    assert.equal(validateInvoice(paid, [], ["c1"]).skonto_taken, 23.8, "an unchanged paid invoice keeps it");
    assert.equal("skonto_taken" in validateInvoice({ ...paid, skonto_taken: 500 }, [], ["c1"]), false);
  });
});

describe("Skonto: e-invoice", () => {
  const terms = (xml) => xml.match(/<ram:SpecifiedTradePaymentTerms><ram:Description>([\s\S]*?)<\/ram:Description>/)[1];
  it("adds the line prescribed by BR-DE-18, followed by a line break", () => {
    for (const generate of [generateXRechnungXML, generateZugferdXML]) {
      assert.equal(terms(generate(invoice(), company, client)), "Zahlbar innerhalb von 30 Tagen.\n#SKONTO#TAGE=10#PROZENT=2.00#\n");
    }
    assert.equal(skonto.eInvoicePaymentTerms(invoice({ skonto_percent: 2.5 }), ""), "#SKONTO#TAGE=10#PROZENT=2.50#\n");
  });
  it("does not state it twice, and leaves other invoices as they were", () => {
    assert.equal(skonto.eInvoicePaymentTerms(invoice(), "Text\n#SKONTO#TAGE=14#PROZENT=3.00#\n"), "Text\n#SKONTO#TAGE=10#PROZENT=2.00#\n");
    const without = invoice({ skonto_percent: undefined, skonto_days: undefined });
    assert.equal(terms(generateXRechnungXML(without, company, client)), "Zahlbar innerhalb von 30 Tagen.");
  });
});

describe("Skonto: printed invoice", () => {
  for (const template of ["classic", "modern", "minimal"]) {
    it(`${template}: percentage, last day and both amounts`, async () => {
      const text = plain(await loadUi().renderDocument({ doc: invoice(), company, clients: [client], template }));
      assert.ok(text.includes(SENTENCE), text);
      assert.match(text, /Zahlbar innerhalb von 30 Tagen\./);
    });
    it(`${template}: a paid invoice shows what was deducted, not the offer`, async () => {
      const ui = loadUi();
      const paid = plain(await ui.renderDocument({ doc: invoice({ status: "paid", paid_at: "2026-12-29", skonto_taken: 23.8 }), company, clients: [client], template }));
      assert.match(paid, /Mit Skonto bezahlt: 23,80 € abgezogen, 1\.166,20 € erhalten\./);
      assert.doesNotMatch(paid, /Skonto bei Zahlung/);
      assert.doesNotMatch(plain(await ui.renderDocument({ doc: invoice({ status: "paid" }), company, clients: [client], template })), /Skonto/);
    });
  }
  it("says nothing on credit notes and invoices without Skonto", async () => {
    const ui = loadUi();
    for (const patch of [{ document_type: "credit_note" }, { skonto_percent: undefined, skonto_days: undefined }]) {
      assert.doesNotMatch(plain(await ui.renderDocument({ doc: invoice(patch), company, clients: [client] })), /Skonto/);
    }
  });
  it("follows the document language and handles a single day", async () => {
    const ui = loadUi();
    assert.match(plain(ui.run("skontoSentence(__input)", invoice({ skonto_days: 1, skonto_percent: 2.5 }))), /^2,5 % Skonto bei Zahlung bis 23\.12\.2026 \(innerhalb von 1 Tag\)/);
    ui.run("RechlyI18n.setLanguages({ document: 'en' })");
    assert.match(plain(ui.run("skontoSentence(__input)", invoice())), /^2 % early payment discount if paid by 01\.01\.2027 \(within 10 days\): 23,80 € deduction/);
  });
});

describe("Skonto: reports count the money that arrived", () => {
  const paid = invoice({ status: "paid", paid_at: "2027-01-01", skonto_taken: 23.8 });
  it("splits the deduction over the VAT rates to the cent", () => {
    const parts = skonto.splitSkonto([{ rate: 19, net: 100, tax: 19 }, { rate: 7, net: 50, tax: 3.5 }], 5.17);
    assert.equal(Math.round(parts.reduce((sum, p) => sum + p.net + p.tax, 0) * 100), 517);
    assert.deepEqual(parts.map((p) => p.rate).sort(), [19, 7]);
  });
  it("UStVA: lowers revenue and VAT in the period of the payment", () => {
    const report = (basis, period) => tax.computeUstva(tax.revenueLines([paid], company, basis), [], period);
    const december = tax.periodFor(2026, 12), january = tax.periodFor(2027, 1);
    assert.deepEqual([report("soll", december).kz81Net, report("soll", december).kz81Tax], [1000, 190]);
    assert.deepEqual([report("soll", january).kz81Net, report("soll", january).kz81Tax], [-20, -3.8]);
    assert.deepEqual([report("ist", january).kz81Net, report("ist", january).kz81Tax], [980, 186.2]);
  });
  it("UStVA: § 13b revenue stays in its own field", () => {
    const reverse = { ...paid, reverse_charge: true, items: [{ ...paid.items[0], tax_rate_percent: 0 }], total_vat: 0, total_gross: 1000, skonto_taken: 20 };
    assert.equal(tax.computeUstva(tax.revenueLines([reverse], company, "ist"), [], tax.periodFor(2027, 1)).kz60Net, 980);
  });
  it("EÜR, dashboard and project report", () => {
    assert.equal(tax.computeEuer([paid], [], company, 2027).totalIncome, 1166.2);
    const month = insights.monthlyRevenue([paid], "2026-12-31", 1)[0];
    assert.deepEqual([month.paid, month.open], [1166.2, 0]);
    const store = { company: {}, clients: [], expenses: [], invoices: [{ ...paid, project_id: "p" }], business: { projects: [{ id: "p", name: "Beratung", budget: 0 }], tasks: [], documents: [] } };
    const report = projectReports(store)[0];
    assert.deepEqual([report.invoiced, report.paid], [1000, 980]);
  });
});

describe("Skonto: AI draft", () => {
  const draft = async (text) => {
    const { parsed } = await parseInvoiceDraft(text, [], false, { ollama_host: "http://127.0.0.1:9" });
    return [parsed.due_days, parsed.skonto_percent, parsed.skonto_days, parsed.payment_terms];
  };
  it("takes the agreed days instead of a fixed seven", async () => {
    assert.deepEqual(await draft("10 Std. Beratung à 120€, zahlbar in 14 Tagen mit 2% Skonto"), [14, 2, 14, "Zahlbar innerhalb von 14 Tagen."]);
    assert.deepEqual(await draft("10 Std. Beratung à 120€; 14 Tage 2 % Skonto, 30 Tage netto"), [30, 2, 14, "Zahlbar innerhalb von 30 Tagen."]);
    assert.deepEqual(await draft("Hosting 250 €, zahlbar in 30 Tagen, 3 Prozent Skonto innerhalb von 10 Tagen"), [30, 3, 10, "Zahlbar innerhalb von 30 Tagen."]);
  });
  it("leaves the days open when none are named, and invents no Skonto", async () => {
    assert.deepEqual(await draft("Hosting 250 €, 2 % Skonto, 30 Tage netto"), [30, 2, null, "Zahlbar innerhalb von 30 Tagen."]);
    assert.deepEqual(await draft("Hosting 250 €, zahlbar in 14 Tagen"), [14, null, null, "Zahlbar innerhalb von 14 Tagen ohne Abzug."]);
  });
});

describe("Skonto: storage and backup", () => {
  it("comes back unchanged from a backup", () => {
    const source = getDefaultStore();
    source.clients = [client];
    source.invoices = [invoice({ status: "paid", skonto_taken: 23.8 }), invoice({ id: "inv-2", invoice_number: "RE-2026-002" })];
    const bundle = createRechlyBackupBundle(source);
    const target = { ...getDefaultStore(), clients: [], invoices: [], offers: [], products: [], expenses: [] };
    const { updatedStore } = executeMigrationImport(target, bundle);
    const fields = updatedStore.invoices.map((i) => [i.invoice_number, i.skonto_percent, i.skonto_days, i.skonto_taken]).sort();
    assert.deepEqual(fields, [["RE-2026-001", 2, 10, 23.8], ["RE-2026-002", 2, 10, undefined]]);
    validateStore(updatedStore);
  });
  it("leaves invalid values from a backup out", () => {
    assert.deepEqual(skonto.cleanSkontoFields({ skonto_percent: 200, skonto_days: 10, skonto_taken: 5000, total_gross: 1190 }, true), {});
    assert.deepEqual(skonto.cleanSkontoFields({ skonto_percent: 2, skonto_days: 10, skonto_taken: 23.8, total_gross: 1190 }, false), { skonto_percent: 2, skonto_days: 10 });
  });
});
