/* Dashboard figures (ui/insights.js): monthly revenue, to-do list, top customers, chart layout. */
"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const insights = require("../ui/insights.js");
const { loadUi } = require("./uiHarness.cjs");

const TODAY = "2026-12-22";
let n = 0;
/** Demo invoice (no real data). */
const inv = (over = {}) => ({ id: `inv-${(n += 1)}`, client_id: "c1", status: "sent", issue_date: "2026-12-01", due_date: "2026-12-31", total_gross: 119, created_at: n, ...over });

describe("monthly revenue", () => {
  it("covers the last twelve months up to the current one, oldest first", () => {
    const keys = insights.monthKeys(TODAY, 12);
    assert.equal(keys.length, 12);
    assert.equal(keys[0], "2026-01");
    assert.equal(keys[11], "2026-12");
    assert.deepEqual(insights.monthKeys("2026-02-10", 3), ["2025-12", "2026-01", "2026-02"]);
  });

  it("splits issued invoices into paid and open and leaves drafts out", () => {
    const series = insights.monthlyRevenue([
      inv({ status: "paid", total_gross: 1000 }),
      inv({ status: "sent", total_gross: 500 }),
      inv({ status: "draft", total_gross: 9999 }),
      inv({ status: "paid", issue_date: "2026-11-15", total_gross: 200.1 }),
      inv({ status: "paid", issue_date: "2026-11-20", total_gross: 100.2 }),
      inv({ status: "paid", issue_date: "2025-06-01", total_gross: 777 }),
    ], TODAY, 12);
    assert.deepEqual(series[11], { key: "2026-12", paid: 1000, open: 500, total: 1500, count: 2 });
    assert.deepEqual(series[10], { key: "2026-11", paid: 300.3, open: 0, total: 300.3, count: 2 });
    assert.equal(series.reduce((sum, m) => sum + m.count, 0), 4, "draft and too old invoice are not counted");
  });

  it("subtracts credit notes in the month they were issued", () => {
    const series = insights.monthlyRevenue([
      inv({ status: "paid", total_gross: 1000 }),
      inv({ status: "sent", document_type: "credit_note", total_gross: 250 }),
    ], TODAY, 12);
    assert.equal(series[11].paid, 750);
    assert.equal(series[11].open, 0);
  });

  it("compares the newest month with the one before", () => {
    assert.equal(insights.monthTrend([{ total: 1000 }, { total: 1500 }]), 50);
    assert.equal(insights.monthTrend([{ total: 1000 }, { total: 400 }]), -60);
    assert.equal(insights.monthTrend([{ total: 0 }, { total: 400 }]), null, "no base, no percentage");
    assert.equal(insights.monthTrend([{ total: 5 }]), null);
  });
});

describe("to-do list", () => {
  it("puts overdue invoices first (longest first), then accepted offers, due soon, drafts, expiring offers", () => {
    const invoices = [
      inv({ id: "draft", status: "draft", total_gross: 50 }),
      inv({ id: "soon", due_date: "2026-12-24" }),
      inv({ id: "late-7", due_date: "2026-12-15" }),
      inv({ id: "late-26", due_date: "2026-11-26" }),
      inv({ id: "later", due_date: "2027-01-30" }),
      inv({ id: "paid", status: "paid", due_date: "2026-11-01" }),
      inv({ id: "credit", document_type: "credit_note", due_date: "2026-11-01" }),
    ];
    const offers = [
      { id: "o-accepted", status: "accepted", total_gross: 800 },
      { id: "o-expiring", status: "sent", valid_until: "2026-12-25", total_gross: 300 },
      { id: "o-far", status: "sent", valid_until: "2027-02-01", total_gross: 300 },
    ];
    const todo = insights.todoList(invoices, offers, TODAY, 10);
    assert.deepEqual(todo.items.map((i) => `${i.kind}:${i.id}:${i.days}`), [
      "overdue:late-26:26", "overdue:late-7:7", "offer-accepted:o-accepted:0", "due-soon:soon:2", "draft:draft:0", "offer-expiring:o-expiring:3",
    ]);
    assert.equal(todo.total, 6);
  });

  it("shows the amount that is still due and keeps the full count when the list is cut", () => {
    const invoices = [inv({ id: "a", due_date: "2026-12-01", total_gross: 1000, prepaid_amount: 400 }), inv({ id: "b", due_date: "2026-12-02" }), inv({ id: "c", due_date: "2026-12-03" })];
    const todo = insights.todoList(invoices, [], TODAY, 2);
    assert.equal(todo.items.length, 2);
    assert.equal(todo.total, 3);
    assert.equal(todo.items[0].amount, insights.duePayable(invoices[0]));
  });

  it("is empty without data", () => {
    assert.deepEqual(insights.todoList([], [], TODAY, 6), { items: [], total: 0 });
    assert.deepEqual(insights.todoList(undefined, undefined, TODAY), { items: [], total: 0 });
  });
});

describe("customers", () => {
  const clients = [{ id: "c1", name: "Musterfirma GmbH" }, { id: "c2", name: "Beispiel AG" }];
  const invoices = [
    inv({ client_id: "c1", status: "paid", total_gross: 1000 }),
    inv({ client_id: "c1", status: "sent", total_gross: 500, due_date: "2026-12-10" }),
    inv({ client_id: "c2", status: "sent", total_gross: 2000 }),
    inv({ client_id: "c2", status: "draft", total_gross: 9000 }),
    inv({ client_id: "c2", status: "paid", issue_date: "2024-01-01", total_gross: 5000 }),
  ];

  it("ranks customers by issued amount in the last twelve months", () => {
    const top = insights.topClients(invoices, clients, TODAY, 12, 5);
    assert.deepEqual(top.map((r) => [r.name, r.total, r.count]), [["Beispiel AG", 2000, 1], ["Musterfirma GmbH", 1500, 2]]);
  });

  it("adds up issued, open and overdue amounts per customer", () => {
    const totals = insights.clientTotals(invoices, TODAY);
    assert.deepEqual(totals.get("c1"), { total: 1500, open: 500, overdue: 500, count: 2 });
    assert.deepEqual(totals.get("c2"), { total: 7000, open: 2000, overdue: 0, count: 2 });
  });
});

describe("chart layout", () => {
  it("chooses a round axis above the largest month", () => {
    assert.deepEqual(insights.niceScale(6961.5, 4).ticks, [0, 2000, 4000, 6000, 8000]);
    assert.deepEqual(insights.niceScale(90, 4).ticks, [0, 25, 50, 75, 100]);
    assert.equal(insights.niceScale(0, 4).max, 1000, "an empty chart still has an axis");
  });

  it("stacks open on paid with a gap, inside the plot, with thin columns", () => {
    const series = insights.monthlyRevenue([inv({ status: "paid", total_gross: 1000 }), inv({ total_gross: 500 })], TODAY, 12);
    const layout = insights.chartLayout(series, 640, 240);
    assert.equal(layout.columns.length, 12);
    const last = layout.columns[11];
    assert.ok(last.width <= 24 && last.width >= 6);
    assert.ok(Math.abs(last.paid.y + last.paid.height - layout.baseline) < 0.001, "paid part stands on the baseline");
    assert.ok(Math.abs(last.paid.y - (last.open.y + last.open.height) - 2) < 0.001, "2px between the two parts");
    assert.ok(last.open.y >= layout.pad.top);
    assert.ok(layout.columns.every((c) => c.x >= layout.pad.left && c.x + c.width <= 640 - layout.pad.right));
    assert.equal(layout.columns[0].paid.height, 0);
  });
});

describe("dashboard page", () => {
  // The page uses the real date: the demo invoices are issued on the first of the current month.
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const store = () => ({
    company: { name: "Musterfirma GmbH" },
    clients: [{ id: "c1", name: "Beispiel <b>AG</b>" }],
    products: [], expenses: [], offers: [{ id: "o1", offer_number: "AN-1", client_id: "c1", status: "accepted", total_gross: 800 }],
    invoices: [
      inv({ id: "i1", invoice_number: "RE-1", status: "paid", issue_date: thisMonth, total_gross: 1000 }),
      inv({ id: "i2", invoice_number: "RE-2", issue_date: thisMonth, due_date: "2000-01-01", total_gross: 500 }),
      inv({ id: "i3", invoice_number: "RE-3", status: "draft", issue_date: thisMonth, total_gross: 50 }),
    ],
  });

  it("shows the chart, the to-do list and the largest customers, with customer names escaped", () => {
    const ui = loadUi();
    ui.run(`currentStore = ${JSON.stringify(store())};`);
    const html = ui.run("(() => { const c = { innerHTML: '' }; renderDashboardView(c); return c.innerHTML; })()");
    assert.match(html, /class="rev-chart"/);
    assert.match(html, /Zu erledigen/);
    assert.match(html, /Größte Kunden/);
    assert.match(html, /Umwandeln/);
    assert.match(html, /Beispiel &lt;b&gt;AG&lt;\/b&gt;/);
    assert.doesNotMatch(html, /Beispiel <b>AG<\/b>/);
    assert.match(html, /class="rev-bar rev-paid"/);
    assert.match(html, /class="rev-bar rev-open"/);
    assert.match(html, /<details class="rev-table">/, "the chart has a table view");
  });

  it("keeps the first steps while there are hardly any invoices", () => {
    const ui = loadUi();
    const data = store();
    data.invoices = data.invoices.slice(0, 1);
    data.offers = [];
    ui.run(`currentStore = ${JSON.stringify(data)};`);
    const html = ui.run("(() => { const c = { innerHTML: '' }; renderDashboardView(c); return c.innerHTML; })()");
    assert.match(html, /NÄCHSTE SCHRITTE/);
    assert.doesNotMatch(html, /Größte Kunden/);
  });
});
