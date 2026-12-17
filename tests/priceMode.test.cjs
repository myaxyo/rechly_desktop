/* Netto/Brutto price entry (price_mode "gross"), as on Rechly Web. */
"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const price = require("../ui/priceMode.js");
const { validateInvoice, validateOffer, validateDocumentItems } = require("../out/invoiceValidation");
const { generateXRechnungXML } = require("../out/eRechnung");
const { validateStore } = require("../out/storageValidation");
const { getDefaultStore } = require("../out/storeDefaults");
const { createRechlyBackupBundle, executeMigrationImport } = require("../out/migration");
const { assertCiiXsd, xmllintAvailable } = require("./ciiXsd.cjs");
const { loadUi, textOf } = require("./uiHarness.cjs");

const RATES = [19, 7, 0, 7.8, 5.5, 20];

/** Deterministic pseudo-random numbers, so failures can be replayed. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const cents = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The net-mode totals as validateDocumentItems computed them before gross entry existed. */
function legacyNetTotals(items) {
  const groups = new Map();
  for (const item of items) {
    let q = item.quantity;
    let p = item.price;
    if (q < 0) { q = Math.abs(q); p = -p; }
    const total = cents(q * p * (1 - (item.discount_percent ?? 0) / 100));
    const rate = item.tax_rate_percent ?? 0;
    groups.set(rate, cents((groups.get(rate) ?? 0) + total));
  }
  let subtotal = 0;
  let vat = 0;
  for (const [rate, net] of groups) {
    subtotal = cents(subtotal + net);
    vat = cents(vat + cents((net * rate) / 100));
  }
  return { subtotal, total_vat: vat, total_gross: cents(subtotal + vat) };
}

/** Items typed as gross prices (2 decimals) and stored net, like the editor does. */
function grossItems(random, count) {
  return Array.from({ length: count }, (_, i) => {
    const rate = RATES[Math.floor(random() * RATES.length)];
    const grossCents = 1 + Math.floor(random() * 500000);
    const quantity = [1, 2, 3, 0.5, 1.25, 7, 12.5][Math.floor(random() * 7)];
    return {
      description: `Position ${i + 1}`,
      quantity,
      price: price.netUnitPriceFromGross(grossCents / 100, rate),
      tax_rate_percent: rate,
      // Line gross in whole cents, rounded half up with integer math (quantities have ≤ 2 decimals).
      typedLineCents: Math.floor((Math.round(quantity * 100) * grossCents + 50) / 100),
    };
  });
}

const baseInvoice = (extra = {}) => ({
  id: "inv-1",
  invoice_number: "RE-2026-0100",
  client_id: "c1",
  issue_date: "2026-12-17",
  due_date: "2026-12-31",
  status: "draft",
  ...extra,
});

describe("price mode math", () => {
  it("normalizes the mode (only 'gross' is gross)", () => {
    assert.equal(price.normalizePriceMode("gross"), "gross");
    for (const value of ["net", undefined, null, "", "GROSS", 1]) assert.equal(price.normalizePriceMode(value), "net");
  });

  it("gives back every typed gross price exactly after storing it net", () => {
    const random = rng(7);
    for (let i = 0; i < 20000; i++) {
      const rate = RATES[i % RATES.length];
      const gross = Math.round(random() * 10000000) / 100;
      const stored = price.netUnitPriceFromGross(gross, rate);
      assert.equal(price.grossUnitPrice(stored, rate), gross, `${gross} @ ${rate} %`);
    }
  });

  it("keeps net mode totals exactly as before", () => {
    const random = rng(11);
    for (let run = 0; run < 3000; run++) {
      const items = Array.from({ length: 1 + Math.floor(random() * 6) }, () => ({
        quantity: [1, 2, 0.5, 3.75, -1, 10][Math.floor(random() * 6)],
        price: Math.round((random() * 2000 - 200) * 10000) / 10000,
        tax_rate_percent: RATES[Math.floor(random() * RATES.length)],
        discount_percent: random() < 0.2 ? 10 : 0,
      })).filter((item) => !(item.quantity < 0 && item.price < 0));
      if (!items.length) continue;
      const { subtotal, total_vat, total_gross } = price.documentTotals(items, "net");
      assert.deepEqual({ subtotal, total_vat, total_gross }, legacyNetTotals(items));
    }
  });

  it("makes the typed gross amounts the document total, with net + VAT adding up", () => {
    const random = rng(23);
    for (let run = 0; run < 3000; run++) {
      const items = grossItems(random, 1 + Math.floor(random() * 8));
      const totals = price.documentTotals(items, "gross");
      const typedTotal = items.reduce((sum, it) => sum + it.typedLineCents, 0) / 100;
      assert.equal(totals.total_gross, typedTotal);
      assert.equal(cents(totals.subtotal + totals.total_vat), totals.total_gross);
      for (const group of totals.groups) {
        // EN 16931 BR-CO-17: VAT per rate may differ from round(basis × rate) by less than one unit.
        assert.ok(Math.abs(group.vat - cents((group.net * group.rate) / 100)) < 1, `rate ${group.rate}`);
        assert.equal(cents(group.net + group.vat), group.gross);
      }
    }
  });

  it("rounds gross lines half up", () => {
    const line = price.lineAmounts({ quantity: 1.25, price: price.netUnitPriceFromGross(2726.22, 20), tax_rate_percent: 20 }, "gross");
    assert.equal(line.gross, 3407.78);
    assert.equal(price.lineAmounts({ quantity: -1.25, price: price.netUnitPriceFromGross(2726.22, 20), tax_rate_percent: 20 }, "gross").gross, -3407.78);
  });

  it("treats negative quantity like a negative price in both modes", () => {
    for (const mode of ["net", "gross"]) {
      const a = price.lineAmounts({ quantity: -2, price: 50, tax_rate_percent: 19 }, mode);
      const b = price.lineAmounts({ quantity: 2, price: -50, tax_rate_percent: 19 }, mode);
      assert.deepEqual(a, b);
    }
  });
});

describe("validation", () => {
  it("stores gross invoices with authoritative totals and drops 'net'", () => {
    const items = [
      { description: "Beratung", quantity: 1, price: price.netUnitPriceFromGross(100, 19), tax_rate_percent: 19 },
      { description: "Fachbuch", quantity: 3, price: price.netUnitPriceFromGross(24.99, 7), tax_rate_percent: 7 },
    ];
    const gross = validateInvoice(baseInvoice({ items, price_mode: "gross" }), [], ["c1"]);
    assert.equal(gross.price_mode, "gross");
    assert.equal(gross.total_gross, 174.97);
    assert.equal(gross.subtotal, 154.1);
    assert.equal(gross.total_vat, 20.87);
    assert.deepEqual(gross.items.map((it) => it.total), [84.03, 70.07]);

    const net = validateInvoice(baseInvoice({ items, price_mode: "net" }), [], ["c1"]);
    assert.equal("price_mode" in net, false);
    assert.equal(net.total_gross, cents(net.subtotal + net.total_vat));

    assert.throws(() => validateInvoice(baseInvoice({ items, price_mode: "brutto" }), [], ["c1"]), /Preiseingabe/);
  });

  it("validates offers the same way", () => {
    const offer = validateOffer({ id: "off-1", offer_number: "AN-2026-001", client_id: "c1", price_mode: "gross", items: [
      { description: "Website", quantity: 1, price: price.netUnitPriceFromGross(1999, 19), tax_rate_percent: 19 },
    ] }, [], ["c1"]);
    assert.equal(offer.price_mode, "gross");
    assert.equal(offer.total_gross, 1999);
    assert.equal(offer.subtotal, 1679.83);
    assert.equal(offer.total_vat, 319.17);
  });

  it("keeps validateDocumentItems in net mode by default", () => {
    const summary = validateDocumentItems([{ description: "A", quantity: 1, price: 84.03, tax_rate_percent: 19 }]);
    assert.equal(summary.total_gross, 100);
  });

  it("checks price_mode in stored data", () => {
    const store = getDefaultStore();
    store.clients = [{ id: "c1", name: "Beispielkunde AG" }];
    store.invoices = [baseInvoice({ price_mode: "gross", items: [{ description: "A", quantity: 1, price: 10, tax_rate_percent: 19 }] })];
    store.offers = [{ id: "off-1", offer_number: "AN-2026-001", client_id: "c1", price_mode: "net", items: [] }];
    validateStore(store);
    store.offers[0].price_mode = "brutto";
    assert.throws(() => validateStore(store), /Preiseingabe/);
  });
});

describe("e-invoice", () => {
  const company = {
    name: "Musterfirma GmbH", address_line1: "Musterstraße 1", postal_code: "12345", city: "Musterstadt", country: "DE",
    email: "info@musterfirma.de", vat_id: "DE123456789", bank_name: "Musterbank", bank_iban: "DE89370400440532013000", bank_bic: "COBADEFFXXX",
  };
  const client = { id: "c1", name: "Beispielkunde AG", address_line1: "Beispielweg 2", postal_code: "54321", city: "Beispielstadt", country: "DE", leitweg_id: "991-12345-73" };
  const amounts = (xml, tag) => [...xml.matchAll(new RegExp(`<ram:${tag}[^>]*>([-\\d.]+)</ram:${tag}>`, "g"))].map((m) => Number(m[1]));

  it("carries net line amounts that add up to the stored gross invoice", () => {
    const random = rng(99);
    for (let run = 0; run < 300; run++) {
      const items = grossItems(random, 1 + Math.floor(random() * 6)).map(({ typedLineCents, ...item }) => item);
      if (run % 5 === 0) {
        items.push({ description: "Rabatt", quantity: 1, price: price.netUnitPriceFromGross(-5, items[0].tax_rate_percent), tax_rate_percent: items[0].tax_rate_percent, is_discount: true });
      }
      const invoice = validateInvoice(baseInvoice({ items, price_mode: "gross" }), [], ["c1"]);
      const xml = generateXRechnungXML(invoice, company, client);
      const [grand] = amounts(xml, "GrandTotalAmount");
      const [basis] = amounts(xml, "TaxBasisTotalAmount");
      assert.equal(grand, invoice.total_gross);
      assert.equal(basis, invoice.subtotal);
      const [taxTotal] = [...xml.matchAll(/<ram:TaxTotalAmount currencyID="EUR">([-\d.]+)</g)].map((m) => Number(m[1]));
      assert.equal(taxTotal, invoice.total_vat);
      // Line nets add up to the line total sum, and quantity × net price gives the line net.
      const lineTotals = amounts(xml, "LineTotalAmount");
      const lineSum = lineTotals.pop();
      assert.equal(cents(lineTotals.reduce((a, b) => a + b, 0)), lineSum);
      const charges = amounts(xml, "ChargeAmount");
      const quantities = [...xml.matchAll(/<ram:BilledQuantity[^>]*>([-\d.]+)</g)].map((m) => Number(m[1]));
      charges.forEach((charge, i) => assert.ok(Math.abs(cents(charge * quantities[i]) - lineTotals[i]) <= 0.01, `line ${i + 1}`));
    }
  });

  it("produces schema-valid XML in gross mode", { skip: !xmllintAvailable() }, () => {
    const invoice = validateInvoice(baseInvoice({ price_mode: "gross", items: [
      { description: "Beratung", quantity: 2.5, price: price.netUnitPriceFromGross(119, 19), tax_rate_percent: 19 },
      { description: "Fachbuch", quantity: 1, price: price.netUnitPriceFromGross(24.99, 7), tax_rate_percent: 7 },
    ] }), [], ["c1"]);
    assertCiiXsd(generateXRechnungXML(invoice, company, client));
  });

  it("ignores gross entry for § 19 UStG (no VAT)", () => {
    const invoice = validateInvoice(baseInvoice({ price_mode: "gross", items: [{ description: "Beratung", quantity: 1, price: 100, tax_rate_percent: 0 }] }), [], ["c1"]);
    const xml = generateXRechnungXML(invoice, { ...company, is_small_business: true }, client);
    assert.deepEqual(amounts(xml, "GrandTotalAmount"), [100]);
  });
});

describe("backup", () => {
  it("keeps gross entry through the JSON backup round trip", () => {
    const source = getDefaultStore();
    source.clients = [{ id: "c1", name: "Beispielkunde AG", address_line1: "Beispielweg 2", postal_code: "54321", city: "Beispielstadt" }];
    source.invoices = [validateInvoice(baseInvoice({ status: "sent", price_mode: "gross", items: [
      { description: "Beratung", quantity: 3, price: price.netUnitPriceFromGross(99.99, 19), tax_rate_percent: 19 },
    ] }), [], ["c1"])];
    source.offers = [validateOffer({ id: "off-1", offer_number: "AN-2026-001", client_id: "c1", price_mode: "gross", items: [
      { description: "Website", quantity: 1, price: price.netUnitPriceFromGross(1999, 19), tax_rate_percent: 19 },
    ] }, [], ["c1"])];
    validateStore(source);
    const bundle = createRechlyBackupBundle(source);
    assert.equal(bundle.invoices[0].price_mode, "gross");
    assert.equal(bundle.invoices[0].items[0].total, 299.97);
    assert.equal(bundle.offers[0].price_mode, "gross");
    const target = getDefaultStore();
    target.invoices = [];
    target.offers = [];
    const { updatedStore } = executeMigrationImport(target, bundle);
    validateStore(updatedStore);
    const invoice = updatedStore.invoices.find((i) => i.invoice_number === "RE-2026-0100");
    assert.equal(invoice.price_mode, "gross");
    assert.equal(invoice.total_gross, 299.97);
    assert.equal(invoice.items[0].total, source.invoices[0].items[0].total);
    assert.equal(updatedStore.offers.find((o) => o.offer_number === "AN-2026-001").price_mode, "gross");
  });
});

describe("printed documents", () => {
  const company = { name: "Musterfirma GmbH", address_line1: "Musterstraße 1", postal_code: "12345", city: "Musterstadt", vat_id: "DE123456789" };
  const clients = [{ id: "c1", name: "Beispielkunde AG", address_line1: "Beispielweg 2", postal_code: "54321", city: "Beispielstadt" }];
  const invoice = validateInvoice(baseInvoice({ status: "sent", price_mode: "gross", items: [
    { description: "Beratung", quantity: 2, price: price.netUnitPriceFromGross(119, 19), tax_rate_percent: 19 },
    { description: "Fachbuch", quantity: 1, price: price.netUnitPriceFromGross(24.99, 7), tax_rate_percent: 7 },
  ] }), [], ["c1"]);

  for (const template of ["classic", "modern", "minimal"]) {
    it(`shows gross prices and the net/VAT split (${template})`, async () => {
      const ui = loadUi();
      const text = textOf(await ui.renderDocument({ kind: "invoice", doc: invoice, company, clients, template }));
      assert.match(text, /Preis brutto/);
      assert.match(text, /Gesamt brutto/);
      assert.match(text, /119,00/);
      assert.match(text, /238,00/);
      assert.match(text, /24,99/);
      assert.match(text, /223,36/, "net subtotal");
      assert.match(text, /38,00/, "19 % VAT");
      assert.match(text, /1,63/, "7 % VAT");
      assert.match(text, /262,99/, "gross total as typed");
    });
  }

  it("prints net prices for § 19 UStG companies", async () => {
    const ui = loadUi();
    const small = validateInvoice(baseInvoice({ status: "sent", price_mode: "gross", items: [{ description: "Beratung", quantity: 1, price: 100, tax_rate_percent: 0 }] }), [], ["c1"]);
    const text = textOf(await ui.renderDocument({ kind: "invoice", doc: small, company: { ...company, is_small_business: true }, clients }));
    assert.doesNotMatch(text, /brutto/);
  });

  it("labels the gross columns in English documents", async () => {
    const ui = loadUi();
    ui.run("RechlyI18n.setLanguages({ ui: 'de', document: 'en' })");
    const text = textOf(await ui.renderDocument({ kind: "invoice", doc: invoice, company, clients }));
    assert.match(text, /Price incl\. VAT/);
    assert.match(text, /Total incl\. VAT/);
  });
});
