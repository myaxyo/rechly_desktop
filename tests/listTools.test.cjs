/* Search, sorting and ranking for the list pages and the search window (ui/listTools.js, ui/palette.js). */
"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const list = require("../ui/listTools.js");
const palette = require("../ui/palette.js");
const { loadUi } = require("./uiHarness.cjs");

describe("list search", () => {
  it("ignores case, accents and ß", () => {
    assert.equal(list.fold("Müller & Söhne Straße"), "muller & sohne strasse");
    assert.ok(list.matches(["Müller & Partner GmbH"], "muller"));
    assert.ok(list.matches(["Hauptstraße 1"], "STRASSE"));
  });

  it("needs every word, in any order and in any of the texts", () => {
    assert.ok(list.matches(["RE-2026-010", "Testbäckerei Sonnenschein", "2.487,10 €"], "sonnen 010"));
    assert.ok(!list.matches(["RE-2026-010", "Testbäckerei Sonnenschein"], "sonnen 011"));
    assert.ok(list.matches(["anything"], "   "), "an empty term matches everything");
    assert.ok(!list.matches([null, undefined, ""], "x"));
  });
});

describe("list sorting", () => {
  const rows = [{ n: "RE-10", v: 5 }, { n: "RE-2", v: null }, { n: "re-1", v: 20 }, { n: "", v: 5 }];

  it("sorts numbers as numbers and texts in natural order", () => {
    assert.deepEqual(list.sortRows(rows, (r) => r.n, "asc").map((r) => r.n), ["re-1", "RE-2", "RE-10", ""]);
    assert.deepEqual(list.sortRows(rows, (r) => r.v, "desc").map((r) => r.v), [20, 5, 5, null]);
  });

  it("keeps empty values last in both directions and equal rows in their order", () => {
    assert.equal(list.sortRows(rows, (r) => r.v, "asc").at(-1).v, null);
    assert.equal(list.sortRows(rows, (r) => r.v, "desc").at(-1).v, null);
    assert.deepEqual(list.sortRows(rows, (r) => r.v, "asc").slice(0, 2).map((r) => r.n), ["RE-10", ""]);
    assert.deepEqual(rows.map((r) => r.n), ["RE-10", "RE-2", "re-1", ""], "the given list is not changed");
  });

  it("flips the direction on the same column and starts fresh on another", () => {
    assert.deepEqual(list.nextSort(null, "amount", "desc"), { key: "amount", dir: "desc" });
    assert.deepEqual(list.nextSort({ key: "amount", dir: "desc" }, "amount", "desc"), { key: "amount", dir: "asc" });
    assert.deepEqual(list.nextSort({ key: "amount", dir: "asc" }, "name"), { key: "name", dir: "asc" });
  });
});

describe("search window ranking", () => {
  const entries = [
    { group: "Seiten", title: "Rechnungen", keywords: "invoices" },
    { group: "Aktionen", title: "Neue Rechnung", keywords: "erstellen" },
    { group: "Kunden", title: "Beispiel AG", subtitle: "Rechnungsempfänger in Musterstadt" },
    { group: "Seiten", title: "Angebote" },
    { group: "Aktionen", title: "Nur per Suche", searchOnly: true },
  ];

  it("prefers the start of a title over a later word and over other fields", () => {
    assert.deepEqual(list.rank(entries, "rech").map((e) => e.title), ["Rechnungen", "Neue Rechnung", "Beispiel AG"]);
    assert.equal(list.rank(entries, "zzz").length, 0);
    assert.ok(list.score("Rechnungen", "rechnungen") > list.score("Rechnungen", "rech"));
    assert.ok(list.score("Rechnung", "rchn") > 0, "letters in order still find the word");
    assert.equal(list.score("Rechnung", "xyz"), 0);
  });

  it("groups the results and hides search-only entries until something is typed", () => {
    const empty = palette.results(entries, "");
    assert.deepEqual(empty.map((e) => e.title), ["Rechnungen", "Angebote", "Neue Rechnung", "Beispiel AG"]);
    const found = palette.results(entries, "nur");
    assert.deepEqual(found.map((e) => e.title), ["Nur per Suche"]);
    const grouped = palette.results(entries, "rech");
    assert.deepEqual(grouped.map((e) => e.group), ["Seiten", "Aktionen", "Kunden"]);
  });

  it("shows a few entries per group at most", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ group: "Rechnungen", title: `RE-2026-${String(i).padStart(3, "0")}` }));
    assert.equal(palette.results(many, "re-2026").length, 6);
  });
});

describe("list pages", () => {
  const store = {
    company: { name: "Musterfirma GmbH" },
    clients: [{ id: "c1", name: "Beispiel AG", city: "Musterstadt" }, { id: "c2", name: "Müller <i>& Partner</i>", city: "Berlin" }],
    products: [{ id: "p1", name: "Beratung", price: 100, vat_rate: 19, unit: "Stunde" }],
    expenses: [{ id: "e1", vendor: "Bürobedarf Muster", category: "Büromaterial", date: "2026-12-05", amount_gross: 64.2 }],
    offers: [{ id: "o1", offer_number: "AN-1", client_id: "c1", status: "sent", issue_date: "2026-12-01", valid_until: "2027-01-01", total_gross: 800 }],
    invoices: [
      { id: "i1", invoice_number: "RE-1", client_id: "c1", status: "paid", issue_date: "2026-12-01", due_date: "2026-12-15", total_gross: 1000, created_at: 1, items: [{ description: "Beratung" }] },
      { id: "i2", invoice_number: "RE-2", client_id: "c2", status: "sent", issue_date: "2026-12-02", due_date: "2099-12-16", total_gross: 250.5, created_at: 2, items: [{ description: "Hosting" }] },
    ],
  };
  const render = (ui, fn) => ui.run(`(() => { const c = { innerHTML: '' }; ${fn}(c); return c.innerHTML; })()`);

  it("every list has a search field, sortable columns and rows that open on click", () => {
    const ui = loadUi();
    ui.run("currentStore = __input", store);
    for (const [fn, kind] of [["renderInvoicesView", "invoice"], ["renderOffersView", "offer"], ["renderClientsView", "client"], ["renderProductsView", "product"], ["renderExpensesView", "expense"]]) {
      const html = render(ui, fn);
      assert.match(html, /id="list-search"/, fn);
      assert.match(html, /class="sortable/, fn);
      assert.match(html, new RegExp(`data-open="${kind}:`), fn);
      assert.match(html, /id="list-results"/, fn);
    }
  });

  it("filters the invoice list by any word and adds up what is shown", () => {
    const ui = loadUi();
    ui.run("currentStore = __input", store);
    render(ui, "renderInvoicesView");
    ui.run("listState.invoices.term = 'muller hosting'");
    const html = ui.run("invoiceResultsHtml()");
    assert.match(html, /RE-2/);
    assert.doesNotMatch(html, /RE-1</);
    assert.match(html, /1 von 2 Rechnungen/);
    assert.match(html, /250,50/);
    assert.match(html, /Müller &lt;i&gt;&amp; Partner&lt;\/i&gt;/, "customer names stay escaped");
    ui.run("listState.invoices.term = 'gibt es nicht'");
    assert.match(ui.run("invoiceResultsHtml()"), /Keine passenden Rechnungen/);
  });

  it("sorts by the chosen column", () => {
    const ui = loadUi();
    ui.run("currentStore = __input", store);
    render(ui, "renderInvoicesView");
    ui.run("listState.invoices.term = ''; listState.invoices.sort = { key: 'amount', dir: 'asc' }");
    const asc = ui.run("invoiceResultsHtml()");
    assert.ok(asc.indexOf("RE-2") < asc.indexOf("RE-1"));
    ui.run("listState.invoices.sort = { key: 'amount', dir: 'desc' }");
    const desc = ui.run("invoiceResultsHtml()");
    assert.ok(desc.indexOf("RE-1") < desc.indexOf("RE-2"));
  });

  it("shows revenue and open amounts per customer", () => {
    const ui = loadUi();
    ui.run("currentStore = __input", store);
    const html = render(ui, "renderClientsView");
    assert.match(html, /1\.000,00/);
    assert.match(html, /250,50/);
  });
});
