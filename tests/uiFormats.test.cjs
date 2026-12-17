/* List screens show German money and dates (1.234,56 €, 17.12.2026) like the invoice list. */
"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi, textOf } = require("./uiHarness.cjs");

const store = () => ({
  company: { name: "Musterfirma GmbH" },
  clients: [{ id: "c1", name: "Beispielkunde AG" }],
  invoices: [],
  offers: [
    { id: "o1", offer_number: "AN-2026-001", client_id: "c1", issue_date: "2026-12-01", valid_until: "2027-12-31", status: "sent", total_gross: 1234.5, items: [] },
    { id: "o2", offer_number: "AN-2026-002", client_id: "c1", issue_date: "", valid_until: "", status: "draft", total_gross: -59.5, items: [] },
  ],
  products: [{ id: "p1", name: "Workshop", price: 500, tax_rate_percent: 19, unit_of_measure: "Tag" }],
  expenses: [
    { id: "e1", vendor_name: "Software GmbH", description: "Lizenz <b>Pro</b>", category: "Software", date: "2026-11-12", amount_gross: 119, vat_rate: 19 },
    { id: "e2", vendor_name: "", category: "Bücher", amount_gross: 1053.5, vat_rate: 7 },
  ],
});

function render(view) {
  const ui = loadUi();
  ui.run("currentStore = __input", store());
  const container = { innerHTML: "" };
  ui.ctx[view](container);
  return textOf(container.innerHTML);
}

describe("German formats on list screens", () => {
  it("products show German prices", () => {
    const text = render("renderProductsView");
    assert.match(text, /500,00\s€/);
    assert.doesNotMatch(text, /\d\.\d{2} €/);
  });

  it("offers show German totals", () => {
    const text = render("renderOffersView");
    assert.match(text, /1\.234,50\s€/);
    assert.doesNotMatch(text, /\d\.\d{2} €/);
  });

  it("negativeAmountsUseGermanFormat", () => {
    const text = render("renderOffersView");
    assert.match(text, /-59,50\s€/);
    assert.doesNotMatch(text, /59\.50/);
  });

  it("expenses show German dates and amounts", () => {
    const text = render("renderExpensesView");
    assert.match(text, /12\.11\.2026/);
    assert.match(text, /1\.053,50\s€/);
    assert.doesNotMatch(text, /2026-11-12/);
  });

  it("missingDatesShowDash", () => {
    assert.match(render("renderExpensesView"), /—/);
    assert.doesNotMatch(render("renderExpensesView"), /undefined/);
  });
});
