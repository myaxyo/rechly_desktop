"use strict";
// A8: the product description is carried onto the invoice/offer line (BT-154).
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi, textOf } = require("./uiHarness.cjs");
const { readLoadedUiSource } = require("./readUiSource.cjs");
const { validateDocumentItems, validateOffer, validateInvoice } = require("../out/invoiceValidation");
const { generateXRechnungXML, generateZugferdXML } = require("../out/eRechnung");
const { createRechlyBackupBundle, executeMigrationImport } = require("../out/migration");
const { getDefaultStore } = require("../out/storeDefaults");
const { validateStore } = require("../out/storageValidation");
const { assertCiiXsd } = require("./ciiXsd.cjs");

const company = {
  name: "Muster Design Studio",
  address_line1: "Musterstraße 1",
  postal_code: "10115",
  city: "Berlin",
  country: "DE",
  vat_id: "DE123456789",
  bank_iban: "DE89370400440532013000",
};
const client = { id: "client-1", name: "Beispiel GmbH", address_line1: "Beispielweg 2", postal_code: "50667", city: "Köln", country: "DE" };
const multiLine = "EAN 4006381333931\nTeile-Nr. <A-17> & Zubehör";
const invoice = (items) => ({
  id: "inv-1",
  invoice_number: "RE-2026-030",
  client_id: "client-1",
  issue_date: "2026-12-11",
  due_date: "2026-12-25",
  status: "sent",
  items,
});

describe("A8: adding a saved product to a line", () => {
  const { ctx } = loadUi();
  it("uses the name as line text and the product description as second text", () => {
    const texts = ctx.productLineTexts({ name: "Akkuschrauber", description: multiLine });
    assert.equal(texts.description, "Akkuschrauber");
    assert.equal(texts.long_description, multiLine);
  });
  it("adds no second text when the product has no description", () => {
    assert.deepEqual({ ...ctx.productLineTexts({ name: "Akkuschrauber", description: "" }) }, { description: "Akkuschrauber", long_description: "" });
    assert.deepEqual({ ...ctx.productLineTexts({ name: "Akkuschrauber" }) }, { description: "Akkuschrauber", long_description: "" });
  });
  it("falls back to the description when a product has no name, without duplicating it", () => {
    assert.deepEqual({ ...ctx.productLineTexts({ description: "Nur Beschreibung" }) }, { description: "Nur Beschreibung", long_description: "" });
    assert.deepEqual({ ...ctx.productLineTexts({ name: "Gleich", description: "Gleich" }) }, { description: "Gleich", long_description: "" });
  });
  it("the editor row has an editable, escaped description textarea that is read and saved", () => {
    const html = ctx.buildInvoiceItemRowHtml({ description: "Akkuschrauber", long_description: multiLine });
    assert.match(html, /<textarea class="item-long-desc(?: [\w-]+)*" rows="2"[^>]*>EAN 4006381333931\nTeile-Nr\. &lt;A-17&gt; &amp; Zubehör<\/textarea>/);
    const ui = readLoadedUiSource();
    assert.match(ui, /long_description: tr\.querySelector\('\.item-long-desc'\)/, "readInvoiceItemRow reads the description");
    assert.match(ui, /if \(longDesc\) itObj\.long_description = longDesc;/, "saveNewInvoice stores the description");
    assert.match(ui, /const \{ description, long_description \} = productLineTexts\(product\);/, "addProductItem uses productLineTexts");
  });
});

describe("A8: PDF rendering", () => {
  for (const template of ["classic", "modern", "minimal"]) {
    it(`${template}: name in bold, multi-line description below it, escaped`, async () => {
      const ui = loadUi();
      const html = await ui.renderDocument({
        doc: invoice([{ description: "Akku <Pro>", long_description: multiLine, quantity: 1, price: 99, tax_rate_percent: 19 }]),
        company,
        clients: [client],
        template,
      });
      assert.match(html, /<b class="item-name">Akku &lt;Pro&gt;<\/b><div class="item-long-description"[^>]*>EAN 4006381333931<br>Teile-Nr\. &lt;A-17&gt; &amp; Zubehör<\/div>/);
      assert.doesNotMatch(html, /<A-17>/);
    });

    it(`${template}: old line items without a description still render`, async () => {
      const ui = loadUi();
      const html = await ui.renderDocument({ doc: invoice([{ description: "Beratung", quantity: 1, price: 99, tax_rate_percent: 19 }]), company, clients: [client], template });
      assert.match(html, /<b class="item-name">Beratung<\/b>/);
      assert.doesNotMatch(html, /item-long-description/);
      assert.match(textOf(html), /Beratung/);
    });
  }
});

describe("A8: storage and validation", () => {
  it("keeps and normalizes the description on invoices and offers", () => {
    const { items } = validateDocumentItems([{ description: "Akku", long_description: "  Zeile 1\r\nZeile 2  \n", quantity: 1, price: 10, tax_rate_percent: 19 }]);
    assert.equal(items[0].long_description, "Zeile 1\nZeile 2");
    const blank = validateDocumentItems([{ description: "Akku", long_description: "   ", quantity: 1, price: 10, tax_rate_percent: 19 }]);
    assert.equal("long_description" in blank.items[0], false);
    const offer = validateOffer({ id: "off-1", offer_number: "AN-1", client_id: "client-1", items: [{ description: "Akku", long_description: multiLine, quantity: 1, price: 10, tax_rate_percent: 19 }] }, [], ["client-1"]);
    assert.equal(offer.items[0].long_description, multiLine);
    // Offer → invoice conversion copies the validated items as they are (main.ts offers:convert).
    const converted = validateInvoice({ ...invoice(offer.items), id: "inv-2" }, [], ["client-1"]);
    assert.equal(converted.items[0].long_description, multiLine);
  });
  it("rejects control characters and overly long descriptions", () => {
    assert.throws(() => validateDocumentItems([{ description: "A", long_description: "x\u0007", quantity: 1, price: 1 }]), /Steuerzeichen/);
    assert.throws(() => validateDocumentItems([{ description: "A", long_description: "x".repeat(2001), quantity: 1, price: 1 }]), /maximal 2000/);
  });
  it("store validation accepts the field and rejects non-text values", () => {
    const store = getDefaultStore();
    store.invoices[0].items[0].long_description = multiLine;
    assert.equal(validateStore(store).invoices[0].items[0].long_description, multiLine);
    store.invoices[0].items[0].long_description = 42;
    assert.throws(() => validateStore(store), /long_description muss Text sein/);
  });
  it("JSON backup export and import keep the description", () => {
    const store = getDefaultStore();
    store.invoices[0].items[0].long_description = multiLine;
    const bundle = createRechlyBackupBundle(store);
    assert.equal(bundle.invoices[0].items[0].long_description, multiLine);
    const target = getDefaultStore();
    target.invoices = [];
    const { updatedStore } = executeMigrationImport(target, { invoices: bundle.invoices });
    assert.equal(updatedStore.invoices[0].items[0].long_description, multiLine);
    validateStore(updatedStore);
  });
});

describe("A8: XML writes the name to BT-153 and the description to BT-154", () => {
  it("adds ram:Description after ram:Name only when set, and stays XSD-valid", () => {
    const doc = invoice([
      { description: "Akku <Pro>", long_description: multiLine, quantity: 1, unit_of_measure: "Stück", price: 99, tax_rate_percent: 19 },
      { description: "Beratung", quantity: 2, unit_of_measure: "Stunde", price: 50, tax_rate_percent: 19 },
    ]);
    for (const xml of [generateXRechnungXML(doc, company, client), generateZugferdXML(doc, company, client)]) {
      assert.match(xml, /<ram:SpecifiedTradeProduct>\s*<ram:Name>Akku &lt;Pro&gt;<\/ram:Name>\s*<ram:Description>EAN 4006381333931\nTeile-Nr\. &lt;A-17&gt; &amp; Zubehör<\/ram:Description>\s*<\/ram:SpecifiedTradeProduct>/);
      assert.match(xml, /<ram:SpecifiedTradeProduct>\s*<ram:Name>Beratung<\/ram:Name>\s*<\/ram:SpecifiedTradeProduct>/);
      assert.equal((xml.match(/<ram:Description>/g) || []).length, 1);
      assertCiiXsd(xml);
    }
  });
});
