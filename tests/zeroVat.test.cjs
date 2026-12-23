"use strict";
/*
 * VAT category of 0 % lines in the e-invoice (demo data only). A validator
 * accepts Z or E for any 0 % line, so these tests check the category itself.
 * Set RECHLY_ZERO_VAT_XML_DIR to keep the generated files for KoSIT.
 */
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadUi, textOf } = require("./uiHarness.cjs");
const { assertCiiXsd } = require("./ciiXsd.cjs");
const { generateXRechnungXML, generateZugferdXML, eInvoiceZeroVatWarning } = require("../out/eRechnung");
const { validateInvoice } = require("../out/invoiceValidation");
const { parseEInvoiceData } = require("../out/identifiers");
const { createRechlyBackupBundle } = require("../out/migration");
const { getDefaultStore } = require("../out/storeDefaults");
const { validateStore } = require("../out/storageValidation");
const zeroVatRules = require("../ui/zeroVat.js");
const dictionary = require("../ui/i18n-en.js");

const company = {
  name: "Musterfirma GmbH", address_line1: "Musterstraße 1", postal_code: "12345", city: "Musterstadt", country: "DE",
  phone: "+49 30 1234567", email: "rechnung@musterfirma.example", vat_id: "DE123456789", tax_number: "12/345/67890",
  bank_iban: "DE89370400440532013000", bank_bic: "COBADEFFXXX",
};
const dutch = {
  id: "c1", name: "Voorbeeld Handel B.V.", address_line1: "Voorbeeldstraat 2", postal_code: "1011 AB", city: "Amsterdam",
  country: "NL", vat_id: "NL123456789B01", email: "inkoop@voorbeeld.example",
};
const swiss = {
  id: "c1", name: "Muster Handels AG", address_line1: "Beispielgasse 3", postal_code: "8001", city: "Zürich",
  country: "CH", vat_id: "CHE123456789", email: "einkauf@muster-handel.example",
};
const german = {
  id: "c1", name: "Beispiel AG", address_line1: "Beispielweg 2", postal_code: "54321", city: "Beispielstadt",
  country: "DE", email: "einkauf@beispiel.example",
};
const line = (description, rate = 0, extra = {}) => ({ description, quantity: 2, unit_of_measure: "Stück", price: 100, tax_rate_percent: rate, ...extra });
function invoice(zeroVat, extra = {}) {
  return validateInvoice({
    id: "inv-1", invoice_number: "RE-2026-020", client_id: "c1", issue_date: "2026-12-01", due_date: "2026-12-15",
    delivery_date: "2026-11-30", status: "draft", items: [line("Schreibtisch")],
    ...extra,
    ...(zeroVat || extra.e_invoice ? { e_invoice: { ...extra.e_invoice, ...(zeroVat ? { zero_vat: zeroVat } : {}) } } : {}),
  }, [], ["c1"]);
}
/** Breakdown rows as [category, reason text, reason code, rate]. */
function breakdown(xml) {
  const settlement = xml.slice(xml.indexOf("<ram:ApplicableHeaderTradeSettlement>"));
  return [...settlement.matchAll(/<ram:ApplicableTradeTax>([\s\S]*?)<\/ram:ApplicableTradeTax>/g)].map(([, tax]) => {
    const get = (tag) => tax.match(new RegExp(`<ram:${tag}>(.*?)</ram:${tag}>`))?.[1] ?? null;
    return [get("CategoryCode"), get("ExemptionReason"), get("ExemptionReasonCode"), get("RateApplicablePercent")];
  });
}
function lineCategories(xml) {
  return [...xml.matchAll(/<ram:SpecifiedLineTradeSettlement>[\s\S]*?<ram:CategoryCode>(.*?)<\/ram:CategoryCode>/g)].map((m) => m[1]);
}
function keep(name, xml) {
  const dir = process.env.RECHLY_ZERO_VAT_XML_DIR;
  if (dir) fs.writeFileSync(path.join(dir, `${name}.xml`), xml);
}

const CASES = [
  ["intraEu", { reason: "intra_eu_supply" }, dutch, {}, [["K", "Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1 Buchst. b UStG)", "VATEX-EU-IC", "0"]]],
  ["exportGoods", { reason: "export" }, swiss, {}, [["G", "Steuerfreie Ausfuhrlieferung (§ 4 Nr. 1 Buchst. a UStG)", "VATEX-EU-G", "0"]]],
  ["outsideScope", { reason: "outside_scope" }, swiss, { items: [line("Beratung"), line("Rabatt", 0, { quantity: 1, price: -20, is_discount: true })] }, [["O", "Nicht im Inland steuerbare Leistung", "VATEX-EU-O", "0"]]],
  ["zeroRated", { reason: "zero_rated" }, german, { items: [line("Photovoltaikanlage"), line("Reparatur", 19)] }, [["Z", null, null, "0"], ["S", null, null, "19"]]],
  ["exempt", { reason: "exempt", note: "Steuerfrei nach § 4 Nr. 21 UStG" }, german, { items: [line("Unterricht")] }, [["E", "Steuerfrei nach § 4 Nr. 21 UStG", null, "0"]]],
  ["exemptPlain", { reason: "exempt" }, german, {}, [["E", "Steuerbefreite Leistung", null, "0"]]],
  ["reverseChargeMixed", { reason: "reverse_charge" }, { ...german, vat_id: "DE987654321" }, { items: [line("Bauleistung"), line("Material", 19)] }, [["AE", "Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG)", "VATEX-EU-AE", "0"], ["S", null, null, "19"]]],
  ["intraEuCredit", { reason: "intra_eu_supply" }, dutch, { document_type: "credit_note", preceding_invoice_number: "RE-2026-019", preceding_invoice_date: "2026-11-01" }, [["K", "Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1 Buchst. b UStG)", "VATEX-EU-IC", "0"]]],
];

describe("VAT category of 0 % lines", () => {
  for (const [name, zeroVat, client, extra, expected] of CASES) {
    it(`${name}: category, reason and code on lines and breakdown, schema-valid`, () => {
      const inv = invoice(zeroVat, extra);
      assert.equal(eInvoiceZeroVatWarning(inv, company, client), null);
      for (const [profile, generate] of [["xrechnung", generateXRechnungXML], ["zugferd", generateZugferdXML]]) {
        const xml = generate(inv, company, client);
        assert.deepEqual(breakdown(xml), expected);
        assert.deepEqual([...new Set(lineCategories(xml))], expected.map((row) => row[0]));
        assertCiiXsd(xml);
        if (profile === "xrechnung") keep(name, xml);
      }
    });
  }

  it("intra-EU: the delivery address is the customer's, or the invoice's own delivery location", () => {
    const shipTo = (xml) => xml.match(/<ram:ShipToTradeParty>[\s\S]*?<\/ram:ShipToTradeParty>/)?.[0] ?? "";
    assert.match(shipTo(generateXRechnungXML(invoice({ reason: "intra_eu_supply" }), company, dutch)), /Voorbeeld Handel B\.V\.[\s\S]*<ram:CountryID>NL</);
    const delivery = { name: "Lager Wien", street: "Beispielgasse 1", postal_code: "1010", city: "Wien", country: "AT" };
    const xml = generateXRechnungXML(invoice({ reason: "intra_eu_supply" }, { e_invoice: { delivery } }), company, dutch);
    assert.match(shipTo(xml), /Lager Wien[\s\S]*<ram:CountryID>AT</);
    keep("intraEuDelivery", xml);
    assert.equal(shipTo(generateXRechnungXML(invoice({ reason: "export" }), company, swiss)), "", "only this case needs it");
  });

  it("outside the scope of VAT: no VAT IDs and no rate on lines and discounts (BR-O-02, BR-O-05, BR-O-06)", () => {
    const inv = invoice({ reason: "outside_scope" }, { items: [line("Beratung"), line("Rabatt", 0, { quantity: 1, price: -20, is_discount: true })] });
    const xml = generateXRechnungXML(inv, company, swiss);
    assert.doesNotMatch(xml, /schemeID="VA"/);
    assert.match(xml, /schemeID="FC">12\/345\/67890</);
    assert.equal((xml.match(/<ram:RateApplicablePercent>/g) || []).length, 1, "only the breakdown has the rate");
  });

  it("invoices without a stored reason stay category Z", () => {
    const xml = generateXRechnungXML(invoice(null), company, german);
    assert.deepEqual(breakdown(xml), [["Z", null, null, "0"]]);
    assert.equal(eInvoiceZeroVatWarning(invoice(null), company, german), null);
  });

  it("§ 19 and § 13b UStG win over a stored reason", () => {
    const small = generateXRechnungXML(invoice({ reason: "export" }), { ...company, is_small_business: true }, swiss);
    assert.deepEqual(breakdown(small), [["E", "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.", null, "0"]]);
    const reverse = invoice({ reason: "export" }, { reverse_charge: true });
    assert.equal(reverse.e_invoice, undefined);
    assert.equal(breakdown(generateXRechnungXML(reverse, company, { ...german, vat_id: "DE987654321" }))[0][0], "AE");
  });
});

describe("what the export needs per reason", () => {
  const warn = (zeroVat, comp, client, extra) => eInvoiceZeroVatWarning(invoice(zeroVat, extra), comp, client);
  it("names the missing detail instead of writing a file validators reject", () => {
    const intraEu = { reason: "intra_eu_supply" };
    assert.match(warn(intraEu, { ...company, vat_id: "" }, dutch), /Ihre USt-IdNr\./);
    assert.match(warn(intraEu, company, { ...dutch, vat_id: " " }), /USt-IdNr\. des Kunden/);
    assert.match(warn(intraEu, company, { ...dutch, vat_id: "DE987654321" }), /anderen EU-Land/);
    assert.match(warn(intraEu, company, { ...dutch, country: "DE" }), /anderes EU-Land/);
    assert.match(warn({ reason: "reverse_charge" }, company, german), /BR-AE-2/);
    assert.match(warn({ reason: "export" }, { ...company, vat_id: "" }, swiss), /BR-G-2/);
    assert.match(warn({ reason: "outside_scope" }, company, swiss, { items: [line("Beratung"), line("Buch", 7)] }), /BR-O-11/);
    assert.match(warn({ reason: "outside_scope" }, { ...company, tax_number: "" }, swiss), /BR-CO-26/);
  });

  it("both export handlers check it and every message has an English text", () => {
    const main = fs.readFileSync(path.join(__dirname, "../src/main.ts"), "utf8");
    assert.equal((main.match(/eInvoiceZeroVatWarning\(inv, company, client\)/g) || []).length, 2);
    const source = fs.readFileSync(path.join(__dirname, "../src/eRechnung.ts"), "utf8");
    const messages = [...source.matchAll(/"(E-Rechnung unvollständig[^"]*)"/g)].map((m) => m[1]).filter((m) => /innergemein|Ausfuhr|steuerbar/.test(m));
    assert.equal(messages.length, 7);
    const texts = zeroVatRules.ZERO_VAT_REASONS.flatMap((r) => { const info = zeroVatRules.reasonInfo(r); return [info.label, info.help, info.notice]; });
    for (const key of [...messages, ...texts]) assert.ok(dictionary[key], `English text for "${key}"`);
  });
});

describe("storing the reason", () => {
  it("accepts known reasons only and keeps the note only for other exemptions", () => {
    assert.deepEqual(parseEInvoiceData({ zero_vat: { reason: "export", note: "x" } }), { zero_vat: { reason: "export" } });
    assert.deepEqual(parseEInvoiceData({ zero_vat: { reason: "exempt", note: " § 4 Nr. 21 UStG " } }), { zero_vat: { reason: "exempt", note: "§ 4 Nr. 21 UStG" } });
    assert.throws(() => parseEInvoiceData({ zero_vat: { reason: "toString" } }), /Grund für 0 %/);
  });

  it("survives the store check and the backup", () => {
    const data = getDefaultStore();
    data.company = { ...data.company, ...company };
    data.clients = [dutch];
    data.invoices = [invoice({ reason: "intra_eu_supply" })];
    assert.deepEqual(validateStore(data).invoices[0].e_invoice, { zero_vat: { reason: "intra_eu_supply" } });
    assert.deepEqual(createRechlyBackupBundle(data).invoices[0].e_invoice, { zero_vat: { reason: "intra_eu_supply" } });
  });

  it("credit notes and copies keep it", () => {
    const app = fs.readFileSync(path.join(__dirname, "../ui/app.js"), "utf8");
    assert.equal((app.match(/source\.e_invoice\?\.zero_vat \? \{ zero_vat: source\.e_invoice\.zero_vat \}/g) || []).length, 2);
  });
});

describe("printed document", () => {
  const render = (doc, client, template, comp = company, kind = "invoice") => loadUi().renderDocument({ kind, doc, company: comp, clients: [client], template });
  for (const template of ["classic", "modern", "minimal"]) {
    it(`${template}: prints the note and, for intra-EU supplies, the customer's VAT ID`, async () => {
      const inv = invoice({ reason: "intra_eu_supply" });
      const de = textOf(await render(inv, dutch, template));
      assert.match(de, /Steuerfreie innergemeinschaftliche Lieferung \(§ 4 Nr\. 1 Buchst\. b UStG\)\./);
      assert.match(de, /NL123456789B01/);
      const ui = loadUi();
      ui.run("RechlyI18n.setLanguages({ ui: 'de', document: 'en' })");
      const en = textOf(await ui.renderDocument({ kind: "invoice", doc: inv, company, clients: [dutch], template }));
      assert.match(en, /VAT-exempt intra-Community supply \(§ 4 Nr\. 1 lit\. b UStG\)\./);
      const reverse = textOf(await render(invoice(null, { reverse_charge: true }), { ...german, vat_id: "DE987654321" }, template));
      assert.match(reverse, /DE987654321/);
      const plain = await render(invoice(null), german, template);
      assert.doesNotMatch(plain, /zero-vat-notice/);
      assert.doesNotMatch(await render({ ...inv, offer_number: "AN-1" }, dutch, template, company, "offer"), /zero-vat-notice/);
    });
  }

  it("escapes the user's own text", async () => {
    const html = await render(invoice({ reason: "exempt", note: "<img src=x onerror=1>" }), german, "classic");
    assert.match(html, /&lt;img src=x/);
    assert.doesNotMatch(html, /<img src=x/);
  });
});
