"use strict";
// Every paid invoice gets the day of its payment, and that day can be corrected later.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi, textOf } = require("./uiHarness.cjs");
const { assertInvoiceUpdateAllowed } = require("../out/invoiceRules");
const { validateInvoice, stampPaymentDate, applySkontoPayment } = require("../out/invoiceValidation");
const { createRechlyBackupBundle, executeMigrationImport } = require("../out/migration");
const { getDefaultStore } = require("../out/storeDefaults");
const { validateStore } = require("../out/storageValidation");
const taxReports = require("../ui/taxReports.js");

const invoice = (patch = {}) => ({
  id: "inv-1", invoice_number: "RE-2026-001", client_id: "c1", document_type: "invoice",
  issue_date: "2026-11-20", due_date: "2026-12-20", status: "sent",
  items: [{ description: "Beratung", quantity: 1, price: 1000, tax_rate_percent: 19 }],
  ...patch,
});
const validate = (patch) => validateInvoice(invoice(patch), [], ["c1"]);
const skonto = { skonto_percent: 2, skonto_days: 30 };
/** What the main process does with an update. */
const update = (previous, { with_skonto: withSkonto, ...patch }) => {
  assertInvoiceUpdateAllowed(previous, { with_skonto: withSkonto, ...patch });
  return applySkontoPayment(previous, validateInvoice(stampPaymentDate(previous, { ...previous, ...patch }, "2027-01-01"), [], ["c1"]), withSkonto);
};

describe("Payment date: storing and correcting it", () => {
  it("stores the chosen day, without and with Skonto", () => {
    const plain = update(validate(), { status: "paid", paid_at: "2026-12-03", with_skonto: false });
    assert.deepEqual([plain.status, plain.paid_at, "skonto_taken" in plain], ["paid", "2026-12-03", false]);
    const reduced = update(validate(skonto), { status: "paid", paid_at: "2026-12-03", with_skonto: true });
    assert.deepEqual([reduced.paid_at, reduced.skonto_taken], ["2026-12-03", 23.8]);
  });

  it("corrects the day of a paid invoice and changes nothing else", () => {
    for (const [terms, withSkonto] of [[{}, false], [skonto, true]]) {
      const paid = update(validate(terms), { status: "paid", paid_at: "2026-12-03", with_skonto: withSkonto });
      assert.deepEqual(update(paid, { paid_at: "2026-11-28" }), { ...paid, paid_at: "2026-11-28" });
    }
    const legacy = validate({ status: "paid" });
    assert.equal("paid_at" in legacy, false);
    assert.equal(update(legacy, { paid_at: "2026-11-28" }).paid_at, "2026-11-28", "an older invoice without a date gets one");
  });

  it("keeps everything else of an issued invoice locked", () => {
    const paid = update(validate(skonto), { status: "paid", paid_at: "2026-12-03", with_skonto: true });
    assert.throws(() => assertInvoiceUpdateAllowed(validate(), { paid_at: "2026-12-03" }), /unverändert/, "an open invoice has no payment date");
    assert.throws(() => assertInvoiceUpdateAllowed(paid, { paid_at: "2026-12-04", total_gross: 1 }), /unverändert/);
    assert.throws(() => assertInvoiceUpdateAllowed(paid, { paid_at: "2026-12-04", with_skonto: false }), /unverändert/);
    for (const wrong of ["", null, "2026-02-30", "03.12.2026"]) {
      assert.throws(() => assertInvoiceUpdateAllowed(paid, { paid_at: wrong }), /Zahlungsdatum ist ungültig/, String(wrong));
    }
  });
});

describe("Payment date: reports and backup", () => {
  it("counts the payment in the month of the chosen day", () => {
    const paid = update(validate(), { status: "paid", paid_at: "2026-12-03", with_skonto: false });
    const dates = (inv) => taxReports.revenueLines([inv], {}, "ist").map((line) => line.date);
    assert.deepEqual(dates(paid), ["2026-12-03"]);
    assert.deepEqual(dates(update(paid, { paid_at: "2026-11-28" })), ["2026-11-28"]);
  });

  it("is part of the portable backup, for paid invoices only", () => {
    const source = getDefaultStore();
    source.clients = [{ ...source.clients[0], id: "c1", name: "Beispiel GmbH" }];
    source.invoices = [
      update(validate(), { status: "paid", paid_at: "2026-12-03", with_skonto: false }),
      validate({ id: "inv-2", invoice_number: "RE-2026-002" }),
    ];
    const bundle = JSON.parse(JSON.stringify(createRechlyBackupBundle(source)));
    const restore = (data) => {
      const target = getDefaultStore();
      target.invoices = [];
      const { updatedStore } = executeMigrationImport(target, data);
      validateStore(updatedStore);
      return updatedStore.invoices.map((i) => [i.invoice_number, i.paid_at]).sort();
    };
    assert.deepEqual(restore(bundle), [["RE-2026-001", "2026-12-03"], ["RE-2026-002", undefined]]);
    bundle.invoices[0].paid_at = "2026-02-30";
    bundle.invoices[1].paid_at = "2026-12-04";
    assert.deepEqual(restore(bundle), [["RE-2026-001", undefined], ["RE-2026-002", undefined]], "an unreadable or misplaced date is not taken over");
  });
});

describe("Payment date: list and payment window", () => {
  const setup = (inv) => {
    const ui = loadUi();
    ui.run("currentStore = { company: {}, clients: [], invoices: [__input], offers: [], products: [], expenses: [] }; showView = () => {}; showToast = () => {};", inv);
    const calls = [];
    ui.ctx.window.rechly.updateInvoice = async (id, patch) => { calls.push({ id, ...patch }); };
    ui.ctx.window.rechly.getStore = async () => ui.run("currentStore");
    return { ui, calls };
  };

  it("asks for the day also without Skonto, with today preselected", async () => {
    const { ui, calls } = setup(validate());
    await ui.run("setInvoiceStatus('inv-1', 'paid')");
    assert.deepEqual(calls, [], "nothing is saved before the user confirms");
    assert.equal(ui.element("modal-payment").style.display, "flex");
    assert.equal(ui.element("modal-payment-date").value, ui.run("localToday()"));
    assert.equal(ui.element("modal-payment-skonto").hidden, true);
    ui.element("modal-payment-date").value = "2026-12-03";
    await ui.run("submitPayment()");
    assert.deepEqual(calls.map((c) => ({ ...c })), [{ id: "inv-1", status: "paid", paid_at: "2026-12-03", with_skonto: false }]);
  });

  it("shows the Skonto choice when the invoice grants one", async () => {
    const { ui } = setup(validate(skonto));
    await ui.run("setInvoiceStatus('inv-1', 'paid')");
    assert.equal(ui.element("modal-payment-skonto").hidden, false);
    assert.match(textOf(ui.element("modal-payment-options").innerHTML).replace(/\u00a0/g, " "), /Voller Betrag.*Mit 2 % Skonto/s);
  });

  it("corrects the day of a paid invoice without asking for the amount again", async () => {
    const { ui, calls } = setup(validate({ ...skonto, status: "paid", paid_at: "2026-12-03", skonto_taken: 23.8 }));
    assert.match(ui.run("invoiceRowActions(currentStore.invoices[0])"), /Zahlungsdatum ändern/);
    ui.run("changePaymentDate('inv-1')");
    assert.equal(ui.element("modal-payment-date").value, "2026-12-03");
    assert.equal(ui.element("modal-payment-skonto").hidden, true);
    ui.element("modal-payment-date").value = "2026-11-28";
    await ui.run("submitPayment()");
    assert.deepEqual(calls.map((c) => ({ ...c })), [{ id: "inv-1", paid_at: "2026-11-28" }]);
  });

  it("offers the correction for paid invoices only and shows the stored day in the list", () => {
    const { ui } = setup(validate());
    assert.doesNotMatch(ui.run("invoiceRowActions(currentStore.invoices[0])"), /Zahlungsdatum ändern/);
    assert.match(textOf(ui.run("paidAtLine(__input)", validate({ status: "paid", paid_at: "2026-12-03" }))), /am 03\.12\.2026/);
    assert.equal(ui.run("paidAtLine(__input)", validate()), "");
  });
});
