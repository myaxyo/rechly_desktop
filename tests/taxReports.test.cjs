/* § 19 UStG monitor, UStVA and simplified EÜR (ui/taxReports.js), as in Rechly Web. */
"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const tax = require("../ui/taxReports.js");
const price = require("../ui/priceMode.js");
const { validateInvoice } = require("../out/invoiceValidation");
const { loadUi, textOf } = require("./uiHarness.cjs");

let counter = 0;
/** Stored invoice as validateInvoice leaves it (demo data only). */
function invoice({ net = 1000, rate = 19, status = "sent", date = "2026-03-10", paidAt, credit = false, items, priceMode } = {}) {
  counter += 1;
  return validateInvoice({
    id: `inv-${counter}`,
    invoice_number: `RE-T-${counter}`,
    client_id: "c1",
    issue_date: date,
    due_date: date,
    status,
    ...(paidAt ? { paid_at: paidAt } : {}),
    ...(credit ? { document_type: "credit_note" } : {}),
    ...(priceMode ? { price_mode: priceMode } : {}),
    items: items || [{ description: "Leistung", quantity: 1, price: net, tax_rate_percent: rate }],
  }, [], ["c1"]);
}

describe("§ 19 UStG monitor", () => {
  it("rates the limits like the web app (exactly the limit is still allowed)", () => {
    assert.equal(tax.limitStatus(100000, 100000).level, "warn90");
    assert.equal(tax.limitStatus(100000.01, 100000).level, "exceeded");
    assert.equal(tax.limitStatus(79999, 100000).level, "ok");
    assert.equal(tax.limitStatus(80000, 100000).level, "warn80");
    assert.equal(tax.limitStatus(90000, 100000).level, "warn90");
    assert.equal(tax.limitStatus(120000, 100000).remaining, 0);
  });

  it("counts issued invoices minus credit notes by invoice date, never drafts", () => {
    const invoices = [
      invoice({ net: 30000, rate: 0, date: "2026-02-01" }),
      invoice({ net: 5000, rate: 0, date: "2026-03-01", status: "paid", paidAt: "2027-01-05" }),
      invoice({ net: 2000, rate: 0, date: "2026-04-01", credit: true }),
      invoice({ net: 9999, rate: 0, date: "2026-05-01", status: "draft" }),
      invoice({ net: 15000, rate: 0, date: "2025-11-01" }),
    ];
    assert.deepEqual(tax.turnoverByYear(invoices, 2026), { prior: 15000, current: 33000 });
    const monitor = tax.smallBusinessMonitor(invoices, "2026-07-02");
    assert.equal(monitor.currentYear.amount, 33000);
    assert.equal(monitor.priorYear.level, "ok");
    assert.equal(monitor.eligible, true);
    // Day 183 of 365: 33.000 € → ~65.820 € at year end.
    assert.equal(monitor.projection.exceeds, false);
    assert.ok(Math.abs(monitor.projection.yearEnd - 65819.67) < 0.01);
  });

  it("warns before an invoice crosses 100.000 € and after it was crossed", () => {
    const invoices = [invoice({ net: 95000, rate: 0, date: "2026-02-01" })];
    const draft = invoice({ net: 6000, rate: 0, date: "2026-06-01", status: "draft" });
    invoices.push(draft);
    const crossing = tax.checkCrossing(draft, invoices);
    assert.equal(crossing.crosses, true);
    assert.equal(crossing.after, 101000);
    assert.equal(crossing.before, 95000, "the draft itself is not counted twice");
    assert.equal(tax.checkCrossing({ ...draft, subtotal: 5000 }, invoices).crosses, false, "exactly 100.000 € is fine");
    invoices.push(invoice({ net: 10000, rate: 0, date: "2026-03-01" }));
    const after = tax.checkCrossing(draft, invoices);
    assert.equal(after.alreadyExceeded, true);
    assert.equal(after.crosses, false);
    assert.equal(tax.checkCrossing({ ...draft, document_type: "credit_note" }, [invoices[0]]).crosses, false);
    assert.equal(tax.checkCrossing(invoice({ net: 1000, rate: 0, date: "2027-01-02", status: "draft" }), invoices).before, 0, "own year only");
  });
});

describe("UStVA", () => {
  const company = { is_small_business: false };
  const expenses = [
    { id: "e1", date: "2026-02-10", amount_gross: 119, vat_rate: 19, category: "Software & Hosting" },
    { id: "e2", date: "2026-05-10", amount_gross: 107, vat_rate: 7, category: "Büromaterial" },
  ];

  it("fills KZ 81/86/66/83 by invoice date (Sollversteuerung)", () => {
    const invoices = [
      invoice({ net: 1000, rate: 19, date: "2026-01-15" }),
      invoice({ net: 200, rate: 7, date: "2026-03-31", status: "paid", paidAt: "2026-04-03" }),
      invoice({ net: 100, rate: 19, date: "2026-02-01", credit: true }),
      invoice({ net: 5000, rate: 19, date: "2026-02-01", status: "draft" }),
      invoice({ net: 300, rate: 19, date: "2026-04-01" }),
      invoice({ net: 50, rate: 0, date: "2026-03-01" }),
    ];
    const report = tax.computeUstva(tax.revenueLines(invoices, company, "soll"), expenses, tax.periodFor(2026, "Q1"));
    assert.equal(report.kz81Net, 900);
    assert.equal(report.kz81Tax, 171);
    assert.equal(report.kz86Net, 200);
    assert.equal(report.kz86Tax, 14);
    assert.equal(report.taxFreeNet, 50);
    assert.equal(report.kz66Vorsteuer, 19);
    assert.equal(report.kz83Zahllast, 166);
  });

  it("uses payment dates for Istversteuerung", () => {
    const invoices = [
      invoice({ net: 1000, rate: 19, date: "2026-03-20", status: "paid", paidAt: "2026-04-02" }),
      invoice({ net: 500, rate: 19, date: "2026-03-20" }),
      invoice({ net: 200, rate: 19, date: "2026-02-01", status: "paid" }),
    ];
    const q1 = tax.computeUstva(tax.revenueLines(invoices, company, "ist"), [], tax.periodFor(2026, "Q1"));
    const q2 = tax.computeUstva(tax.revenueLines(invoices, company, "ist"), [], tax.periodFor(2026, "Q2"));
    assert.equal(q1.kz81Net, 200, "unpaid invoice and the one paid in April are not in Q1");
    assert.equal(q2.kz81Net, 1000);
  });

  it("splits invoices with several rates and keeps § 24 / foreign VAT out of the Zahllast", () => {
    const mixed = invoice({ date: "2026-05-02", items: [
      { description: "A", quantity: 2, price: 50, tax_rate_percent: 19 },
      { description: "B", quantity: 1, price: 30, tax_rate_percent: 7 },
      { description: "C", quantity: 1, price: 100, tax_rate_percent: 7.8 },
      { description: "D", quantity: 1, price: 100, tax_rate_percent: 20 },
    ] });
    const report = tax.computeUstva(tax.revenueLines([mixed], company, "soll"), [], tax.periodFor(2026, 5));
    assert.equal(report.kz81Net, 100);
    assert.equal(report.kz81Tax, 19);
    assert.equal(report.kz86Net, 30);
    assert.equal(report.kz86Tax, 2.1);
    assert.equal(report.flatRate24Tax, 7.8);
    assert.equal(report.otherRateTax, 20);
    assert.equal(report.kz83Zahllast, 21.1);
    const lines = tax.invoiceRateLines(mixed, company);
    assert.equal(lines.reduce((sum, l) => sum + l.net, 0), mixed.subtotal);
    assert.equal(Math.round(lines.reduce((sum, l) => sum + l.tax, 0) * 100) / 100, mixed.total_vat);
  });

  it("uses the gross-entry VAT for gross invoices", () => {
    const gross = invoice({ date: "2026-06-01", priceMode: "gross", items: [
      { description: "A", quantity: 1, price: price.netUnitPriceFromGross(99.99, 19), tax_rate_percent: 19 },
      { description: "B", quantity: 3, price: price.netUnitPriceFromGross(24.99, 7), tax_rate_percent: 7 },
    ] });
    const report = tax.computeUstva(tax.revenueLines([gross], company, "soll"), [], tax.periodFor(2026, "Q2"));
    assert.equal(report.kz81Net + report.kz86Net, gross.subtotal);
    assert.equal(Math.round((report.kz81Tax + report.kz86Tax) * 100) / 100, gross.total_vat);
  });

  it("builds month and quarter periods", () => {
    assert.deepEqual(tax.periodFor(2028, 2), { from: "2028-02-01", to: "2028-02-29" });
    assert.deepEqual(tax.periodFor(2026, "Q4"), { from: "2026-10-01", to: "2026-12-31" });
    assert.deepEqual(tax.periodFor(2026, "year"), { from: "2026-01-01", to: "2026-12-31" });
  });
});

describe("EÜR", () => {
  it("counts paid invoices by payment date and expenses by date", () => {
    const company = { is_small_business: false };
    const invoices = [
      invoice({ net: 1000, rate: 19, date: "2025-12-20", status: "paid", paidAt: "2026-01-05" }),
      invoice({ net: 500, rate: 19, date: "2026-12-20", status: "paid", paidAt: "2027-01-05" }),
      invoice({ net: 300, rate: 7, date: "2026-03-01", status: "paid" }),
      invoice({ net: 800, rate: 19, date: "2026-03-01" }),
      invoice({ net: 100, rate: 19, date: "2026-04-01", status: "paid", paidAt: "2026-04-10", credit: true }),
    ];
    const expenses = [
      { id: "e1", date: "2026-02-10", amount_gross: 119, vat_rate: 19, category: "Software & Hosting" },
      { id: "e2", date: "2026-05-10", amount_gross: 50, vat_rate: 0, category: "Sonstiges" },
      { id: "e3", date: "2025-05-10", amount_gross: 999, vat_rate: 19, category: "Sonstiges" },
    ];
    const euer = tax.computeEuer(invoices, expenses, company, 2026);
    assert.deepEqual(euer.incomeByRate, [{ rate: 19, net: 900 }, { rate: 7, net: 300 }]);
    assert.equal(euer.collectedVat, 192);
    assert.equal(euer.totalIncome, 1392);
    assert.deepEqual(euer.expenseGroups, [{ category: "Software & Hosting", net: 100 }, { category: "Sonstiges", net: 50 }]);
    assert.equal(euer.paidVorsteuer, 19);
    assert.equal(euer.totalExpenses, 169);
    assert.equal(euer.profit, 1223);
  });

  it("has no VAT for § 19 companies", () => {
    const euer = tax.computeEuer([invoice({ net: 1000, rate: 0, status: "paid", paidAt: "2026-03-01" })], [], { is_small_business: true }, 2026);
    assert.deepEqual(euer.incomeByRate, [{ rate: 0, net: 1000 }]);
    assert.equal(euer.collectedVat, 0);
  });
});

describe("screens", () => {
  const company = () => ({ name: "Musterfirma GmbH", is_small_business: true });
  const container = () => ({ innerHTML: "" });

  it("shows the monitor on the dashboard only for § 19 companies", () => {
    const ui = loadUi();
    ui.run("currentStore = __input", { company: company(), clients: [], invoices: [invoice({ net: 85000, rate: 0, date: `${new Date().getFullYear()}-01-10` })], expenses: [], offers: [], products: [] });
    const html = ui.ctx.smallBusinessMonitorHtml();
    assert.match(textOf(html), /Kleinunternehmer-Grenzen/);
    assert.match(textOf(html), /80 % der 100\.000-€-Grenze erreicht/);
    ui.run("currentStore.company.is_small_business = false");
    assert.equal(ui.ctx.smallBusinessMonitorHtml(), "");
  });

  it("asks before issuing an invoice that crosses the cap", () => {
    const ui = loadUi();
    const year = new Date().getFullYear();
    const draft = invoice({ net: 20000, rate: 0, date: `${year}-06-01`, status: "draft" });
    ui.run("currentStore = __input", { company: company(), clients: [], invoices: [invoice({ net: 90000, rate: 0, date: `${year}-01-10` }), draft], expenses: [], offers: [], products: [] });
    assert.match(ui.ctx.smallBusinessCrossingWarning(draft), /100\.000-€-Grenze/);
    ui.run("currentStore.company.is_small_business = false");
    assert.equal(ui.ctx.smallBusinessCrossingWarning(draft), null);
  });

  it("renders the tax report view with escaped categories", () => {
    const ui = loadUi();
    const year = new Date().getFullYear();
    ui.run("currentStore = __input", {
      company: { name: "Musterfirma GmbH" }, clients: [], offers: [], products: [],
      invoices: [invoice({ net: 1000, rate: 19, date: `${year}-01-15`, status: "paid", paidAt: `${year}-01-20` })],
      expenses: [{ id: "e1", date: `${year}-01-10`, amount_gross: 119, vat_rate: 19, category: "<b>Test</b>" }],
    });
    ui.run("taxState.part = 'Q1'; taxState.year = __input", year);
    const el = container();
    ui.ctx.renderTaxView(el);
    const text = textOf(el.innerHTML);
    assert.match(text, /Umsatzsteuer-Voranmeldung Q1\/\d{4}/);
    assert.match(text, /190,00/);
    assert.match(text, /Gewinn \/ Verlust/);
    assert.doesNotMatch(el.innerHTML, /<b>Test<\/b>/);
  });
});
