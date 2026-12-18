"use strict";
// Invoice rules shared with the web app: drafts first, issued invoices stay unchanged,
// local dates, and "Anderer Satz" VAT rates.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const rules = require("../out/invoiceRules");
const { localIsoDate, localIsoDateInDays } = require("../out/localDate");
const { loadUi } = require("./uiHarness.cjs");

const issued = (status, extra = {}) => ({
  id: "inv-1",
  invoice_number: "RE-2026-001",
  client_id: "c1",
  issue_date: "2026-12-01",
  due_date: "2026-12-15",
  status,
  items: [{ description: "Beratung", quantity: 1, price: 100, tax_rate_percent: 19 }],
  ...extra,
});

describe("invoice status rules", () => {
  it("allows the same transitions as the web app", () => {
    assert.equal(rules.canChangeInvoiceStatus("draft", "sent"), true);
    assert.equal(rules.canChangeInvoiceStatus("draft", "paid"), true);
    assert.equal(rules.canChangeInvoiceStatus("sent", "paid"), true);
    assert.equal(rules.canChangeInvoiceStatus("paid", "sent"), true, "a payment marked by mistake can be undone");
    assert.equal(rules.canChangeInvoiceStatus("sent", "draft"), false);
    assert.equal(rules.canChangeInvoiceStatus("paid", "draft"), false);
    assert.equal(rules.canChangeInvoiceStatus("sent", "sent"), true);
    assert.equal(rules.canChangeInvoiceStatus(undefined, "sent"), true, "missing status counts as draft");
    assert.equal(rules.canChangeInvoiceStatus("draft", "cancelled"), false);
  });

  it("locks sent and paid invoices, not drafts", () => {
    assert.equal(rules.isInvoiceLocked(issued("draft")), false);
    assert.equal(rules.isInvoiceLocked(issued(undefined)), false);
    assert.equal(rules.isInvoiceLocked(issued("sent")), true);
    assert.equal(rules.isInvoiceLocked(issued("paid")), true);
  });

  it("drafts can change freely", () => {
    assert.doesNotThrow(() => rules.assertInvoiceUpdateAllowed(issued("draft"), { payment_terms: "Neu", items: [] }));
    assert.doesNotThrow(() => rules.assertInvoiceUpdateAllowed(issued("draft"), { status: "sent" }));
  });

  it("issued invoices accept only a status change", () => {
    assert.doesNotThrow(() => rules.assertInvoiceUpdateAllowed(issued("sent"), { status: "paid" }));
    assert.doesNotThrow(() => rules.assertInvoiceUpdateAllowed(issued("paid"), { status: "sent" }));
    assert.throws(() => rules.assertInvoiceUpdateAllowed(issued("sent"), { intro_text: "" }), /bleiben unverändert/);
    assert.throws(() => rules.assertInvoiceUpdateAllowed(issued("paid"), { items: [] }), /Gutschrift/);
    assert.throws(() => rules.assertInvoiceUpdateAllowed(issued("sent"), { status: "draft" }), /nicht zurück in den Entwurf/);
  });

  it("repeating unchanged values on an issued invoice is fine", () => {
    const inv = issued("sent");
    assert.doesNotThrow(() => rules.assertInvoiceUpdateAllowed(inv, { ...inv, status: "paid" }));
  });

  it("only drafts can be deleted", () => {
    assert.doesNotThrow(() => rules.assertInvoiceDeletable(issued("draft")));
    assert.doesNotThrow(() => rules.assertInvoiceDeletable(undefined));
    assert.throws(() => rules.assertInvoiceDeletable(issued("sent")), /nicht gelöscht/);
    assert.throws(() => rules.assertInvoiceDeletable(issued("paid")), /nicht gelöscht/);
  });
});

describe("VAT rates", () => {
  it("accepts 0 to 100 with up to two decimals", () => {
    for (const ok of [0, 5.5, 7, 7.8, 19, 20, 8.11, 100]) assert.equal(rules.isValidVatRate(ok), true, String(ok));
    for (const bad of [-1, 100.01, 19.123, Number.NaN, "19", null]) assert.equal(rules.isValidVatRate(bad), false, String(bad));
    assert.doesNotThrow(() => rules.assertVatRate(undefined));
    assert.throws(() => rules.assertVatRate(150), /Ungültiger Steuersatz/);
  });

  it("the UI parses 'Anderer Satz' input like the web", () => {
    const ui = loadUi().ctx;
    assert.equal(ui.parseCustomVatRate("20"), 20);
    assert.equal(ui.parseCustomVatRate("20,5 %"), 20.5);
    assert.equal(ui.parseCustomVatRate("7.75"), 7.75);
    assert.equal(ui.parseCustomVatRate(""), null);
    assert.equal(ui.parseCustomVatRate("101"), null);
    assert.equal(ui.parseCustomVatRate("1,234"), null);
    assert.equal(ui.parseCustomVatRate("abc"), null);
  });
});

describe("local dates", () => {
  it("uses the local calendar day, not the UTC one", () => {
    // 00:30 local time on 1 Jan: UTC may still be 31 Dec, the local day is 1 Jan.
    assert.equal(localIsoDate(new Date(2027, 0, 1, 0, 30)), "2027-01-01");
    assert.equal(localIsoDate(new Date(2026, 11, 31, 23, 59)), "2026-12-31");
  });

  it("adds calendar days across month and DST changes", () => {
    assert.equal(localIsoDateInDays(14, new Date(2026, 11, 20, 12)), "2027-01-03");
    assert.equal(localIsoDateInDays(1, new Date(2027, 2, 27, 23, 30)), "2027-03-28");
    assert.equal(localIsoDateInDays(1, new Date(2027, 9, 30, 23, 30)), "2027-10-31");
  });
});

describe("invoice UI rules", () => {
  it("status selects only offer allowed next statuses", () => {
    const ui = loadUi().ctx;
    const values = (html) => [...html.matchAll(/value="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(values(ui.invoiceStatusOptions("draft", "draft")), ["draft", "sent", "paid"]);
    assert.deepEqual(values(ui.invoiceStatusOptions("sent", "sent")), ["sent", "paid"]);
    assert.deepEqual(values(ui.invoiceStatusOptions("paid", "paid")), ["sent", "paid"]);
    assert.deepEqual(values(ui.invoiceStatusOptions("draft")), ["draft", "sent", "paid"], "new invoices may start in any status");
    assert.equal(ui.isInvoiceLocked({ status: "draft" }), false);
    assert.equal(ui.isInvoiceLocked({ status: "sent" }), true);
  });
});
