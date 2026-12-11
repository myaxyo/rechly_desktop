"use strict";
// A7: country field for clients (ISO 3166-1 alpha-2, default DE).
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi, textOf } = require("./uiHarness.cjs");
const { readLoadedUiSource } = require("./readUiSource.cjs");
const { ISO_COUNTRY_CODES, parseCountryCode } = require("../out/identifiers");
const { generateXRechnungXML, generateZugferdXML } = require("../out/eRechnung");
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
const chClient = { id: "client-ch", name: "Beispiel AG", address_line1: "Beispielgasse 3", postal_code: "6300", city: "Zug", country: "CH" };
const deClient = { id: "client-de", name: "Beispiel GmbH", address_line1: "Beispielweg 2", postal_code: "50667", city: "Köln", country: "DE" };
const invoiceFor = (client) => ({
  id: "inv-1",
  invoice_number: "RE-2026-070",
  client_id: client.id,
  issue_date: "2026-12-11",
  due_date: "2026-12-25",
  status: "sent",
  items: [{ description: "Übersetzung", quantity: 1, unit_of_measure: "Pauschal", price: 500, tax_rate_percent: 19 }],
  subtotal: 500,
  total_vat: 95,
  total_gross: 595,
});

describe("A7: storing and validating the client country", () => {
  it("parseCountryCode accepts ISO codes, defaults to DE and rejects anything else", () => {
    assert.equal(parseCountryCode(undefined), "DE");
    assert.equal(parseCountryCode(""), "DE");
    assert.equal(parseCountryCode(" ch "), "CH");
    assert.equal(parseCountryCode("AT"), "AT");
    assert.throws(() => parseCountryCode("XX"), /Land/);
    assert.throws(() => parseCountryCode("Schweiz"), /Land/);
    assert.throws(() => parseCountryCode(41), /Land/);
  });
  it("the client modal offers the same ISO list with German names, DE first and preselected", () => {
    const { ctx, run } = loadUi();
    assert.deepEqual([...run("CLIENT_COUNTRY_CODES")], [...ISO_COUNTRY_CODES]);
    const html = ctx.clientCountryOptionsHtml("");
    assert.match(html, /^<option value="DE" selected>Deutschland \(DE\)<\/option>/);
    assert.match(ctx.clientCountryOptionsHtml("CH"), /<option value="CH" selected>Schweiz \(CH\)<\/option>/);
    assert.match(ctx.clientCountryOptionsHtml("Atlantis"), /^<option value="Atlantis" selected>Atlantis – bitte Land auswählen<\/option>/);
    const ui = readLoadedUiSource();
    assert.match(ui, /<select id="modal-client-country">/);
    assert.match(ui, /name, contact_person, email, address_line1, postal_code, city, country, vat_id, leitweg_id,/);
  });
  it("legacy country values resolve to ISO codes; missing counts as DE", () => {
    const { ctx } = loadUi();
    for (const [raw, code] of [["", "DE"], [undefined, "DE"], ["Deutschland", "DE"], ["de", "DE"], ["Schweiz", "CH"], ["Frankreich", "FR"], ["Österreich", "AT"], ["uk", "GB"], ["Atlantis", ""]]) {
      assert.equal(ctx.clientCountryCode(raw), code, String(raw));
    }
  });
  it("store validation keeps legacy values but requires text", () => {
    const store = getDefaultStore();
    store.clients[0].country = "Deutschland";
    validateStore(store);
    delete store.clients[0].country;
    validateStore(store);
    store.clients[0].country = 49;
    assert.throws(() => validateStore(store), /country muss Text sein/);
  });
});

describe("A7: address block", () => {
  for (const template of ["classic", "modern", "minimal"]) {
    it(`${template}: country line only for non-DE recipients, in capitals`, async () => {
      const ui = loadUi();
      const ch = textOf(await ui.renderDocument({ doc: invoiceFor(chClient), company, clients: [chClient], template }));
      assert.match(ch, /Zug\s*\n?\s*SCHWEIZ/);
      const de = textOf(await ui.renderDocument({ doc: invoiceFor(deClient), company, clients: [deClient], template }));
      assert.doesNotMatch(de, /DEUTSCHLAND|Deutschland/);
      const legacy = textOf(await ui.renderDocument({ doc: invoiceFor({ ...deClient, country: undefined }), company, clients: [{ ...deClient, country: undefined }], template }));
      assert.doesNotMatch(legacy, /DEUTSCHLAND/);
    });
  }
});

describe("A7: buyer CountryID in XRechnung/ZUGFeRD", () => {
  it("writes CH for a Swiss client and stays schema-valid", () => {
    for (const xml of [generateXRechnungXML(invoiceFor(chClient), company, chClient), generateZugferdXML(invoiceFor(chClient), company, chClient)]) {
      const buyer = xml.slice(xml.indexOf("<ram:BuyerTradeParty>"), xml.indexOf("</ram:BuyerTradeParty>"));
      assert.match(buyer, /<ram:CountryID>CH<\/ram:CountryID>/);
      const seller = xml.slice(xml.indexOf("<ram:SellerTradeParty>"), xml.indexOf("</ram:SellerTradeParty>"));
      assert.match(seller, /<ram:CountryID>DE<\/ram:CountryID>/);
      assertCiiXsd(xml);
    }
  });
  it("clients without a country are written as DE", () => {
    const legacy = { ...deClient, country: undefined };
    const xml = generateXRechnungXML(invoiceFor(legacy), company, legacy);
    const buyer = xml.slice(xml.indexOf("<ram:BuyerTradeParty>"), xml.indexOf("</ram:BuyerTradeParty>"));
    assert.match(buyer, /<ram:CountryID>DE<\/ram:CountryID>/);
    assertCiiXsd(xml);
  });
});
