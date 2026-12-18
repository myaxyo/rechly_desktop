"use strict";
// A4: footer without "E-Mail:" label, phone/fax/website, optional second bank account.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi, textOf } = require("./uiHarness.cjs");
const { readLoadedUiSource } = require("./readUiSource.cjs");
const { generateXRechnungXML, generateZugferdXML } = require("../out/eRechnung");
const { buildGirocodePayload } = require("../out/girocode");
const { createRechlyBackupBundle, executeMigrationImport } = require("../out/migration");
const { getDefaultStore } = require("../out/storeDefaults");
const { validateStore } = require("../out/storageValidation");
const { assertCiiXsd } = require("./ciiXsd.cjs");

const PRIMARY_IBAN = "DE89370400440532013000";
const SECOND_IBAN = "DE02120300000000202051";
const baseCompany = {
  name: "Muster Design Studio",
  legal_form: "Einzelunternehmen",
  address_line1: "Musterstraße 1",
  postal_code: "10115",
  city: "Berlin",
  country: "DE",
  email: "rechnung@muster-design.example",
  vat_id: "DE123456789",
  bank_name: "Musterbank",
  bank_iban: PRIMARY_IBAN,
  bank_bic: "COBADEFFXXX",
};
const fullCompany = {
  ...baseCompany,
  phone: "+49 30 1234567",
  fax: "+49 30 1234568",
  website: "www.muster-design.example",
  bank2_name: "Zweitbank <eG>",
  bank2_iban: SECOND_IBAN,
  bank2_bic: "BYLADEM1001",
};
const client = { id: "client-1", name: "Beispiel GmbH", address_line1: "Beispielweg 2", postal_code: "50667", city: "Köln", country: "DE" };
const invoice = {
  id: "inv-1",
  invoice_number: "RE-2026-040",
  client_id: "client-1",
  issue_date: "2026-12-11",
  due_date: "2026-12-25",
  status: "draft",
  items: [{ description: "Beratung", quantity: 1, unit_of_measure: "Stunde", price: 100, tax_rate_percent: 19 }],
  subtotal: 100,
  total_vat: 19,
  total_gross: 119,
};

function footerOf(html) {
  const at = html.lastIndexOf('class="print-footer-section');
  assert.ok(at > 0, "footer present");
  return html.slice(at);
}

describe("A4: footer contents", () => {
  for (const template of ["classic", "modern", "minimal"]) {
    it(`${template}: all fields set → e-mail without label, phone, fax, website and second account`, async () => {
      const ui = loadUi();
      const html = await ui.renderDocument({ doc: invoice, company: fullCompany, clients: [client], template });
      const footer = textOf(footerOf(html));
      assert.doesNotMatch(footer, /E-Mail:/);
      if (template === "classic") assert.match(footer, /rechnung@muster-design\.example/);
      assert.match(footer, /Tel\. \+49 30 1234567/);
      assert.match(footer, /Fax \+49 30 1234568/);
      assert.match(footer, /www\.muster-design\.example/);
      assert.match(footer, new RegExp(SECOND_IBAN));
      assert.match(footer, /BYLADEM1001/);
      assert.match(footerOf(html), /Zweitbank &lt;eG&gt;/, "second bank name is escaped");
      if (template === "classic") assert.match(footer, new RegExp(PRIMARY_IBAN));
    });

    it(`${template}: no optional fields set → same footer as before, minus the "E-Mail:" label`, async () => {
      const ui = loadUi();
      const html = await ui.renderDocument({ doc: invoice, company: baseCompany, clients: [client], template });
      const footer = textOf(footerOf(html));
      assert.doesNotMatch(footer, /E-Mail:|Tel\.|Fax|www\.|Weitere Bankverbindung/);
      assert.doesNotMatch(html, new RegExp(SECOND_IBAN));
      assert.doesNotMatch(html, /footer-contacts|footer-bank2/, "no extra footer lines");
      if (template === "classic") {
        assert.match(footer, /rechnung@muster-design\.example/);
        // 24 mm as before, plus 4 mm for the Rechly credit line (the bottom page margin
        // shrinks by the same 4 mm, see rechlyCredit.test.cjs).
        assert.match(html, /--din5008-footer-space: 28mm;/, "default footer space unchanged");
        const withoutCredit = await ui.renderDocument({ doc: invoice, company: { ...baseCompany, show_rechly_credit: false }, clients: [client], template });
        assert.match(withoutCredit, /--din5008-footer-space: 24mm;/, "without the credit exactly as before");
      }
    });
  }

  it("classic: reserves more space for a taller pinned footer", async () => {
    const ui = loadUi();
    const html = await ui.renderDocument({ doc: invoice, company: fullCompany, clients: [client], template: "classic" });
    const space = Number(html.match(/--din5008-footer-space: (\d+)mm;/)[1]);
    assert.ok(space > 24, `footer space ${space}mm grows with the number of footer lines`);
  });

  it("settings offer the new fields and validate the second IBAN with the existing helper", () => {
    const ui = readLoadedUiSource();
    for (const id of ["set-fax", "set-website", "set-iban2", "set-bic2", "set-bank2"]) assert.ok(ui.includes(`id="${id}"`), id);
    // The check lives in settingsValidationError(comp) since the settings got tabs.
    assert.match(ui, /comp\.bank2_iban && !isValidIban\(comp\.bank2_iban\)/);
  });
});

describe("A4: data model", () => {
  it("old data without the fields still validates; new fields must be text", () => {
    const legacy = getDefaultStore();
    for (const key of ["fax", "website", "bank2_name", "bank2_iban", "bank2_bic"]) assert.equal(key in legacy.company, false);
    validateStore(legacy);
    const store = getDefaultStore();
    Object.assign(store.company, { fax: "+49 30 1", website: "www.example.org", bank2_name: "Zweitbank", bank2_iban: SECOND_IBAN, bank2_bic: "BYLADEM1001" });
    assert.equal(validateStore(store).company.bank2_iban, SECOND_IBAN);
    store.company.fax = 123;
    assert.throws(() => validateStore(store), /fax muss Text sein/);
  });

  it("JSON backup export/import carries the new fields (default '')", () => {
    const store = getDefaultStore();
    Object.assign(store.company, { name: "Muster Export GmbH", fax: "+49 30 1", website: "www.example.org", bank2_name: "Zweitbank", bank2_iban: SECOND_IBAN, bank2_bic: "BYLADEM1001" });
    const bundle = createRechlyBackupBundle(store);
    assert.equal(bundle.company.fax, "+49 30 1");
    assert.equal(bundle.company.bank2_iban, SECOND_IBAN);
    assert.equal(createRechlyBackupBundle(getDefaultStore()).company.website, "");
    const { updatedStore } = executeMigrationImport(getDefaultStore(), { company: bundle.company });
    assert.equal(updatedStore.company.website, "www.example.org");
    assert.equal(updatedStore.company.bank2_bic, "BYLADEM1001");
    validateStore(updatedStore);
  });
});

describe("A4: GiroCode and e-invoices use only the primary account", () => {
  it("XRechnung and ZUGFeRD write only the primary IBAN", () => {
    for (const xml of [generateXRechnungXML(invoice, fullCompany, client), generateZugferdXML(invoice, fullCompany, client)]) {
      assert.match(xml, new RegExp(`<ram:IBANID>${PRIMARY_IBAN}</ram:IBANID>`));
      assert.equal((xml.match(/<ram:IBANID>/g) || []).length, 1);
      assert.doesNotMatch(xml, new RegExp(SECOND_IBAN));
      assert.doesNotMatch(xml, /BYLADEM1001|Zweitbank/);
      assertCiiXsd(xml);
    }
  });
  it("GiroCode payload is built from the primary account in main.ts", () => {
    const payload = buildGirocodePayload({ name: fullCompany.name, iban: fullCompany.bank_iban, bic: fullCompany.bank_bic, amount: 119, reference: "Rechnung RE-2026-040" });
    assert.match(payload, new RegExp(PRIMARY_IBAN));
    const fs = require("node:fs");
    const source = fs.readFileSync(require("node:path").join(__dirname, "../src/invoicePayment.ts"), "utf8");
    assert.match(source, /iban: company\.bank_iban/);
    assert.doesNotMatch(source, /bank2/);
  });
});
