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

function renderHtml(view, mutate) {
  const ui = loadUi();
  const data = store();
  if (mutate) mutate(data);
  ui.run("currentStore = __input", data);
  const container = { innerHTML: "" };
  ui.ctx[view](container);
  return container.innerHTML;
}
const render = (view, mutate) => textOf(renderHtml(view, mutate));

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

describe("Clearer list pages", () => {
  it("page titles match the sidebar, without (Lokal)", () => {
    assert.match(renderHtml("renderClientsView"), /class="page-title">Kunden</);
    assert.match(renderHtml("renderExpensesView"), /class="page-title">Ausgaben (&amp;|&) Belege</);
    assert.match(renderHtml("renderProductsView"), /class="page-title">Leistungen (&amp;|&) Artikel</);
    for (const view of ["renderClientsView", "renderExpensesView", "renderProductsView"]) {
      assert.doesNotMatch(render(view), /\(Lokal\)/, view);
    }
  });

  it("expenses show vendor and description, escaped", () => {
    const html = renderHtml("renderExpensesView");
    assert.match(html, /Software GmbH/);
    assert.match(html, /Lizenz &lt;b&gt;Pro&lt;\/b&gt;/);
    assert.doesNotMatch(html, /<b>Pro<\/b>/);
  });

  it("client fields are escaped (imported data can hold markup)", () => {
    const html = renderHtml("renderClientsView", (d) => {
      d.clients[0] = { id: "c1", name: "<img src=x onerror=alert(1)>", contact_person: "<b>Erika</b>", city: "Köln & Bonn", email: "a<b>@x.de", leitweg_id: "<i>1</i>" };
    });
    assert.doesNotMatch(html, /<img src=x/);
    assert.doesNotMatch(html, /<b>Erika<\/b>|<i>1<\/i>|a<b>@/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(html, /Köln &amp; Bonn/);
  });

  it("DATEV page says what the export contains", () => {
    const text = render("renderDatevView", (d) => {
      d.invoices = [
        { id: "i1", invoice_number: "RE-1", status: "sent", issue_date: "2026-03-04", total_gross: 100 },
        { id: "i2", invoice_number: "RE-2", status: "paid", issue_date: "2026-11-30", total_gross: 100 },
        { id: "i3", invoice_number: "RE-3", status: "draft", issue_date: "2026-12-01", total_gross: 100 },
      ];
    });
    assert.match(text, /2 Rechnungen von 04\.03\.2026 bis 30\.11\.2026/);
    assert.match(text, /1 Entwurf ist nicht enthalten/);
    assert.match(text, /ausgestellten Rechnungen und Gutschriften \(ohne Entwürfe\)/);
  });

  it("DATEV page with only drafts offers no export", () => {
    const html = renderHtml("renderDatevView", (d) => {
      d.invoices = [
        { id: "i1", invoice_number: "RE-1", status: "draft", issue_date: "2026-12-01", total_gross: 100 },
        { id: "i2", invoice_number: "RE-2", issue_date: "2026-12-02", total_gross: 100 },
      ];
    });
    assert.match(textOf(html), /Noch keine ausgestellten Rechnungen für den Export\./);
    assert.match(textOf(html), /2 Entwürfe sind nicht enthalten/);
    assert.match(html, /exportDatev\(\)"[^>]*disabled|disabled[^>]*exportDatev/);
  });

  it("DATEV page with one issued invoice uses the singular", () => {
    const text = render("renderDatevView", (d) => {
      d.invoices = [{ id: "i1", invoice_number: "RE-1", status: "paid", issue_date: "2026-05-06", total_gross: 100 }];
    });
    assert.match(text, /1 Rechnung vom 06\.05\.2026/);
    assert.doesNotMatch(text, /nicht enthalten/);
  });

  it("DATEV page with no invoices says so and offers no export", () => {
    const html = renderHtml("renderDatevView");
    assert.match(textOf(html), /Noch keine Rechnungen für den Export\./);
    assert.match(html, /exportDatev\(\)"[^>]*disabled|disabled[^>]*exportDatev/);
  });

  it("products: Bearbeiten visible, Duplizieren and Löschen in the menu", () => {
    const html = renderHtml("renderProductsView");
    const at = html.indexOf('<div class="row-menu"');
    assert.ok(at > 0);
    assert.match(html.slice(0, at), /editProduct\('p1'\)/);
    assert.match(html.slice(at), /duplicateProduct\((&#39;|')p1(&#39;|')\)/);
    assert.match(html.slice(at), /deleteProduct\((&#39;|')p1(&#39;|')\)/);
    assert.match(render("renderProductsView"), /19 %/);
  });
});
