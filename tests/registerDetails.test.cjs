"use strict";
/*
 * Register court and register number (§ 35a GmbHG, demo data only): settings,
 * footer of every template, BT-30 / BT-33 in both e-invoices, backups.
 */
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi } = require("./uiHarness.cjs");
const { assertCiiXsd } = require("./ciiXsd.cjs");
const { generateXRechnungXML, generateZugferdXML } = require("../out/eRechnung");
const { validateInvoice } = require("../out/invoiceValidation");
const { normalizeDocumentOptions } = require("../out/documentStyle");
const { createRechlyBackupBundle, executeMigrationImport } = require("../out/migration");
const { getDefaultStore } = require("../out/storeDefaults");
const { validateStore } = require("../out/storageValidation");

const company = {
  name: "Musterfirma GmbH", legal_form: "GmbH", address_line1: "Musterstraße 1", postal_code: "12345", city: "Musterstadt",
  country: "DE", email: "rechnung@musterfirma.example", phone: "030 000000", vat_id: "DE123456789", tax_number: "12/345/67890",
  bank_name: "Musterbank", bank_iban: "DE89370400440532013000", bank_bic: "COBADEFFXXX",
};
const registered = { ...company, register_court: "Amtsgericht Musterstadt & <Nord>", commercial_register_number: "HRB 12345" };
const client = { id: "c1", name: "Beispielbau AG", address_line1: "Beispielweg 2", postal_code: "54321", city: "Beispielstadt", country: "DE", email: "einkauf@beispielbau.example" };
const invoice = (extra = {}) => validateInvoice({
  id: "inv-1", invoice_number: "RE-2027-001", client_id: "c1", issue_date: "2027-01-04", due_date: "2027-01-18", status: "sent",
  items: [{ description: "Beratung", quantity: 1, unit_of_measure: "Stunde", price: 100, tax_rate_percent: 19 }], ...extra,
}, [], ["c1"]);
const notice = { level: 1, notice_number: "MA-2027-001", issue_date: "2027-02-01", fee: 0, days_overdue: 14 };

const DOCUMENTS = {
  invoice: { doc: invoice() },
  "credit note": { doc: invoice({ document_type: "credit_note", preceding_invoice_number: "RE-2026-9" }) },
  offer: { kind: "offer", doc: { ...invoice(), offer_number: "AN-1", valid_until: "2027-02-01" } },
};
async function render(comp, template, { kind = "invoice", doc }) {
  return loadUi().renderDocument({ kind, doc, company: comp, clients: [client], template });
}
function footerOf(html) {
  const at = html.lastIndexOf('class="print-footer-section');
  assert.ok(at > 0, "footer present");
  return html.slice(at);
}

describe("register court and number in the printed footer", () => {
  const COURT = "Registergericht: Amtsgericht Musterstadt &amp; &lt;Nord&gt;";
  for (const [name, document] of Object.entries(DOCUMENTS)) {
    it(`${name}: all templates print both, and nothing changes when they are empty`, async () => {
      assert.ok(footerOf(await render(registered, "classic", document)).includes(`${COURT}<br>Registernummer: HRB 12345`));
      for (const template of ["modern", "minimal"]) {
        assert.ok(footerOf(await render(registered, template, document)).includes(`${COURT} • Registernummer: HRB 12345`), template);
      }
      for (const template of ["classic", "modern", "minimal"]) {
        const empty = { ...company, register_court: " ", commercial_register_number: "" };
        assert.equal(await render(empty, template, document), await render(company, template, document), template);
      }
    });
  }

  it("dunning letter: same footer", () => {
    const ui = loadUi();
    ui.run("currentStore = __input", { company: registered, clients: [client], invoices: [DOCUMENTS.invoice.doc], offers: [], products: [], expenses: [] });
    const html = ui.run("getDunningLetterHtml(__input.inv, __input.notice, __input.comp, __input.client)", { inv: DOCUMENTS.invoice.doc, comp: registered, client, notice });
    assert.ok(footerOf(html).includes(`${COURT}<br>Registernummer: HRB 12345`));
  });

  it("one field alone is printed alone, and the footer keeps enough space", async () => {
    const ui = loadUi();
    const only = { ...company, commercial_register_number: "HRB 12345" };
    const footer = footerOf(await render(only, "modern", DOCUMENTS.invoice));
    assert.match(footer, /class="footer-register"[^>]*>Registernummer: HRB 12345</);
    assert.doesNotMatch(footer, /Registergericht/);
    // Without contact lines the tax column is the tallest one.
    const lines = (comp) => ui.run("classicFooterLines(__input)", { ...comp, email: "", phone: "" });
    const space = (comp) => ui.run("pinnedFooterSpaceMm(__input)", comp);
    const short = { ...registered, register_court: "Amtsgericht Bonn" };
    assert.equal(lines(only), lines(company) + 1);
    assert.equal(lines(short), lines(company) + 2);
    assert.ok(space(short) - space(company) >= 4, "one row more");
  });
});

describe("BT-30 and BT-33 in the e-invoice", () => {
  const exports = { XRechnung: generateXRechnungXML, ZUGFeRD: generateZugferdXML };
  for (const [name, generate] of Object.entries(exports)) {
    it(`${name}: number in SpecifiedLegalOrganization, court in Description, in schema order`, () => {
      const xml = generate(invoice(), registered, client);
      const seller = xml.match(/<ram:SellerTradeParty>[\s\S]*?<\/ram:SellerTradeParty>/)[0];
      assert.match(seller, /<\/ram:Name>\s*<ram:Description>Amtsgericht Musterstadt &amp; &lt;Nord&gt;<\/ram:Description>\s*<ram:SpecifiedLegalOrganization><ram:ID>HRB 12345<\/ram:ID><\/ram:SpecifiedLegalOrganization>\s*<ram:DefinedTradeContact>/);
      assertCiiXsd(xml);
      for (const part of [{ register_court: "Amtsgericht Musterstadt" }, { commercial_register_number: "HRB 12345" }]) {
        const partial = generate(invoice(), { ...company, ...part }, client);
        assert.equal(partial.includes("<ram:SpecifiedLegalOrganization>"), "commercial_register_number" in part);
        assertCiiXsd(partial);
      }
    });
    it(`${name}: unchanged when both are empty`, () => {
      assert.equal(generate(invoice(), { ...company, register_court: "  ", commercial_register_number: "" }, client), generate(invoice(), company, client));
      assert.doesNotMatch(generate(invoice(), company, client), /SpecifiedLegalOrganization/);
    });
  }
});

describe("register details: settings and storage", () => {
  it("are saved trimmed on one line, empty ones are removed, too long ones are refused", () => {
    const saved = normalizeDocumentOptions({ ...company, register_court: "  Amtsgericht\n Musterstadt ", commercial_register_number: " HRB  12345 " });
    assert.equal(saved.register_court, "Amtsgericht Musterstadt");
    assert.equal(saved.commercial_register_number, "HRB 12345");
    const empty = normalizeDocumentOptions({ ...company, register_court: " ", commercial_register_number: "" });
    assert.equal("register_court" in empty || "commercial_register_number" in empty, false);
    assert.throws(() => normalizeDocumentOptions({ ...company, register_court: "A".repeat(101) }), /Registergericht: maximal 100 Zeichen/);
    assert.throws(() => normalizeDocumentOptions({ ...company, commercial_register_number: 5 }), /Registernummer muss Text sein/);
  });

  it("come from the settings form", () => {
    const ui = loadUi();
    ui.element("set-register-court").value = " Amtsgericht Musterstadt ";
    ui.element("set-register-number").value = " HRB 12345 ";
    const collected = ui.run("collectSettingsCompany()");
    assert.equal(collected.register_court, "Amtsgericht Musterstadt");
    assert.equal(collected.commercial_register_number, "HRB 12345");
  });

  it("are validated in the store and survive the portable backup; the court is also written and read under the web app's name", () => {
    const store = getDefaultStore();
    store.company = registered;
    assert.equal(validateStore(store).company.register_court, registered.register_court);
    assert.throws(() => validateStore({ ...store, company: { ...registered, register_court: 7 } }));
    const bundle = JSON.parse(JSON.stringify(createRechlyBackupBundle(store)));
    assert.equal(bundle.company.commercial_register_number, "HRB 12345");
    assert.equal(bundle.company.registry_court, registered.register_court);
    const fromDesktop = executeMigrationImport(getDefaultStore(), { company: bundle.company }).updatedStore.company;
    assert.equal(fromDesktop.register_court, registered.register_court);
    assert.equal(fromDesktop.commercial_register_number, "HRB 12345");
    const fromWeb = executeMigrationImport(getDefaultStore(), { company: { name: "Musterfirma GmbH", registry_court: "Amtsgericht Musterstadt" } }).updatedStore.company;
    assert.equal(fromWeb.register_court, "Amtsgericht Musterstadt");
    store.company = company;
    const plain = createRechlyBackupBundle(store).company;
    assert.equal(["register_court", "registry_court", "commercial_register_number"].some((key) => key in plain), false);
  });
});
