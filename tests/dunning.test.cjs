"use strict";
// Mahnwesen (payment reminders), as on the web: three levels per overdue invoice,
// numbered MA-YYYY-NNN, kept with the invoice, printed as a DIN 5008 letter.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const dunning = require("../out/dunning");
const { validateStore } = require("../out/storageValidation");
const { getDefaultStore } = require("../out/storeDefaults");
const { createRechlyBackupBundle, executeMigrationImport } = require("../out/migration");
const { loadUi, textOf } = require("./uiHarness.cjs");

const TODAY = "2026-12-17";
const invoice = (extra = {}) => ({
  id: "inv-1",
  invoice_number: "RE-2026-040",
  client_id: "c1",
  issue_date: "2026-11-01",
  due_date: "2026-11-15",
  status: "sent",
  subtotal: 190,
  total_vat: 36.1,
  total_gross: 226.1,
  items: [{ description: "Beratung", quantity: 2, price: 95, tax_rate_percent: 19 }],
  ...extra,
});

describe("creating notices", () => {
  it("first notice is a Zahlungserinnerung with number, date and days overdue", () => {
    const inv = invoice();
    const n = dunning.createDunningNotice(inv, [inv], { fee: 0 }, TODAY);
    assert.deepEqual(n, { level: 1, notice_number: "MA-2026-001", issue_date: TODAY, fee: 0, days_overdue: 32 });
  });

  it("levels go up to three and numbers count over all invoices", () => {
    const a = invoice();
    const b = invoice({ id: "inv-2", invoice_number: "RE-2026-041" });
    const all = [a, b];
    a.dunning_notices = [dunning.createDunningNotice(a, all, {}, TODAY)];
    b.dunning_notices = [dunning.createDunningNotice(b, all, {}, TODAY)];
    assert.equal(b.dunning_notices[0].notice_number, "MA-2026-002");
    a.dunning_notices.push(dunning.createDunningNotice(a, all, { fee: 5 }, TODAY));
    a.dunning_notices.push(dunning.createDunningNotice(a, all, { fee: "10", notes: "  Bitte bis Freitag.  " }, TODAY));
    assert.deepEqual(a.dunning_notices.map((n) => [n.level, n.notice_number, n.fee]), [
      [1, "MA-2026-001", 0], [2, "MA-2026-003", 5], [3, "MA-2026-004", 10],
    ]);
    assert.equal(a.dunning_notices[2].notes, "Bitte bis Freitag.");
    assert.throws(() => dunning.createDunningNotice(a, all, {}, TODAY), /alle Mahnstufen/);
    assert.equal(dunning.isDunnable(a, TODAY), false);
  });

  it("numbering starts again in a new year", () => {
    const inv = invoice({ dunning_notices: [{ level: 1, notice_number: "MA-2026-009", issue_date: "2026-12-30", fee: 0, days_overdue: 3 }] });
    assert.equal(dunning.nextDunningNumber([inv], 2027), "MA-2027-001");
    assert.equal(dunning.nextDunningNumber([inv], 2026), "MA-2026-010");
  });

  it("only sent, overdue invoices (no drafts, paid, credit notes, not yet due)", () => {
    assert.throws(() => dunning.createDunningNotice(invoice({ status: "draft" }), [], {}, TODAY), /offene Rechnungen/);
    assert.throws(() => dunning.createDunningNotice(invoice({ status: "paid" }), [], {}, TODAY), /offene Rechnungen/);
    assert.throws(() => dunning.createDunningNotice(invoice({ document_type: "credit_note" }), [], {}, TODAY), /Gutschriften/);
    assert.throws(() => dunning.createDunningNotice(invoice({ due_date: TODAY }), [], {}, TODAY), /nicht überfällig/);
    assert.equal(dunning.isDunnable(invoice({ due_date: TODAY }), TODAY), false, "the due date itself is still on time");
    assert.equal(dunning.isDunnable(invoice(), TODAY), true);
  });

  it("rejects bad fees and too long notes", () => {
    const inv = invoice();
    for (const fee of [-1, 1000.01, 1.234, "abc"]) {
      assert.throws(() => dunning.createDunningNotice(inv, [inv], { fee }, TODAY), /Mahngebühr/, String(fee));
    }
    assert.throws(() => dunning.createDunningNotice(inv, [inv], { notes: "x".repeat(1001) }, TODAY), /Zusatztext/);
    assert.throws(() => dunning.createDunningNotice(inv, [inv], { notes: 5 }, TODAY), /Zusatztext/);
  });
});

describe("storage", () => {
  it("validateStore accepts notices and rejects broken ones", () => {
    const store = getDefaultStore();
    store.clients = [{ id: "c1", name: "Beispielkunde AG" }];
    store.invoices = [invoice({ dunning_notices: [{ level: 1, notice_number: "MA-2026-001", issue_date: TODAY, fee: 0, days_overdue: 32 }] })];
    assert.equal(validateStore(store).invoices[0].dunning_notices.length, 1);
    store.invoices[0].dunning_notices = [{ level: 4, notice_number: "MA-2026-001", issue_date: TODAY, fee: 0 }];
    assert.throws(() => validateStore(store), /Mahnung/);
    store.invoices[0].dunning_notices = "nope";
    assert.throws(() => validateStore(store), /Mahnung/);
  });

  it("notices survive the JSON backup round trip", () => {
    const source = getDefaultStore();
    source.clients = [{ id: "c1", name: "Beispielkunde AG", address_line1: "Beispielweg 2", postal_code: "54321", city: "Beispielstadt" }];
    source.invoices = [invoice({ dunning_notices: [
      { level: 1, notice_number: "MA-2026-001", issue_date: "2026-12-01", fee: 0, days_overdue: 16 },
      { level: 2, notice_number: "MA-2026-002", issue_date: TODAY, fee: 5, days_overdue: 32, notes: "Bitte zahlen." },
    ] })];
    validateStore(source);
    const bundle = createRechlyBackupBundle(source);
    assert.equal(bundle.invoices[0].dunning_notices.length, 2);
    const target = getDefaultStore();
    target.invoices = [];
    const { updatedStore } = executeMigrationImport(target, bundle);
    validateStore(updatedStore);
    const imported = updatedStore.invoices.find((i) => i.invoice_number === "RE-2026-040");
    assert.deepEqual(imported.dunning_notices, source.invoices[0].dunning_notices);
  });
});

describe("letter", () => {
  const company = {
    name: "Musterfirma GmbH", address_line1: "Musterstraße 1", postal_code: "12345", city: "Musterstadt",
    bank_name: "Musterbank", bank_iban: "DE89370400440532013000", bank_bic: "COBADEFFXXX", vat_id: "DE123456789",
  };
  const client = { id: "c1", name: "Beispielkunde AG <b>", address_line1: "Beispielweg 2", postal_code: "54321", city: "Beispielstadt" };

  function letter(lang, notice, comp = company) {
    const ui = loadUi();
    ui.run(`RechlyI18n.setLanguages({ ui: 'de', document: '${lang}' })`);
    return ui.ctx.getDunningLetterHtml(invoice(), notice, comp, client);
  }

  it("German letter: title, body, table with fee and total, DIN footer, no Rechly line", () => {
    const html = letter("de", { level: 2, notice_number: "MA-2026-002", issue_date: TODAY, fee: 5, days_overdue: 32, notes: "Bitte <zahlen>." });
    const text = textOf(html);
    assert.match(text, /1\. Mahnung/);
    assert.match(text, /MA-2026-002/);
    assert.match(text, /17\.12\.2026/);
    assert.match(text, /trotz unserer Zahlungserinnerung/);
    assert.match(text, /226,10\s€/);
    assert.match(text, /Mahngebühr\s+5,00\s€/);
    assert.match(text, /Offener Gesamtbetrag\s+231,10\s€/);
    assert.match(text, /15\.11\.2026 \(32 Tage\)/);
    assert.match(html, /Beispielkunde AG &lt;b&gt;/, "client name escaped");
    assert.match(html, /Bitte &lt;zahlen&gt;\./, "notes escaped");
    assert.match(html, /din5008-footer/);
    assert.match(text, /IBAN: DE89370400440532013000/);
    assert.doesNotMatch(text, /Erstellt mit Rechly/);
  });

  it("no fee row at level 1; English document language", () => {
    const html = letter("en", { level: 1, notice_number: "MA-2026-001", issue_date: TODAY, fee: 0, days_overdue: 32 });
    const text = textOf(html);
    assert.match(text, /Payment reminder/);
    assert.match(text, /Dear Sir or Madam,/);
    assert.match(text, /you may have overlooked/);
    assert.match(text, /Total amount due/);
    assert.doesNotMatch(text, /Reminder fee/);
    assert.match(text, /Kind regards/);
  });

  it("accent colour colours the title like the invoice templates", () => {
    const html = letter("de", { level: 3, notice_number: "MA-2026-003", issue_date: TODAY, fee: 10, days_overdue: 40 }, { ...company, accent_color: "#0e7490" });
    assert.match(html, /<h1[^>]*color: #0e7490[^>]*>\s*2\. Mahnung/);
    assert.match(textOf(html), /§ 288 BGB/);
  });

  it("UI rules: who gets the Mahnen button", () => {
    const ui = loadUi().ctx;
    const old = { ...invoice(), due_date: "2020-01-01" };
    assert.equal(ui.canDun(old), true);
    assert.equal(ui.canDun({ ...old, status: "paid" }), false);
    assert.equal(ui.canDun({ ...old, status: "draft" }), false);
    assert.equal(ui.canDun({ ...old, document_type: "credit_note" }), false);
    assert.equal(ui.canDun({ ...old, due_date: "2999-01-01" }), false);
    const three = [1, 2, 3].map((level) => ({ level, notice_number: `MA-2026-00${level}`, issue_date: TODAY, fee: 0, days_overdue: 1 }));
    assert.equal(ui.canDun({ ...old, dunning_notices: three }), false);
    assert.match(ui.dunningActionButton(old), /Zahlungserinnerung/);
    assert.match(ui.dunningActionButton({ ...old, dunning_notices: three.slice(0, 1) }), /1\. Mahnung/);
    assert.match(ui.dunningStatusLine({ ...old, dunning_notices: three.slice(0, 2) }), /1\. Mahnung/);
  });
});
