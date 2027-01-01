"use strict";
// Customer numbers: free text, unique, own number range, printed and sent as buyer identifier (BT-46).
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi, textOf } = require("./uiHarness.cjs");
const { assertCiiXsd } = require("./ciiXsd.cjs");
const {
  customerNumberFor,
  getNextCustomerNumber,
  advanceCustomerNumberCounter,
  assignMissingCustomerNumbers,
} = require("../out/customerNumbers");
const { generateXRechnungXML, generateZugferdXML } = require("../out/eRechnung");
const {
  parseCsvTextToRows, autoDetectColumnMapping, mapRowsToClients,
  createRechlyBackupBundle, executeMigrationImport,
} = require("../out/migration");
const { getDefaultStore } = require("../out/storeDefaults");
const { validateStore } = require("../out/storageValidation");

const day = new Date(2027, 0, 5);
const company = {
  name: "Muster Design Studio", address_line1: "Musterstraße 1", postal_code: "10115", city: "Berlin", country: "DE",
  email: "info@example.com", phone: "+49 30 000000", vat_id: "DE123456789", bank_iban: "DE89370400440532013000",
};
const client = (patch = {}) => ({
  id: "c1", name: "Beispiel GmbH", address_line1: "Beispielweg 2", postal_code: "50667", city: "Köln", country: "DE", email: "rechnung@example.com", ...patch,
});
const invoice = (patch = {}) => ({
  id: "inv-1", invoice_number: "RE-2027-001", client_id: "c1", document_type: "invoice", status: "sent",
  issue_date: "2027-01-04", due_date: "2027-01-18", delivery_date: "2027-01-04", payment_terms: "Zahlbar innerhalb von 14 Tagen.",
  items: [{ description: "Beratung", quantity: 1, unit_of_measure: "Stunde", price: 100, tax_rate_percent: 19 }],
  subtotal: 100, total_vat: 19, total_gross: 119, ...patch,
});

describe("Customer numbers: one number per client", () => {
  const clients = [client({ customer_number: "K-7" }), client({ id: "c2", name: "Muster AG" })];

  it("takes free text with letters and allows clients without a number", () => {
    assert.equal(customerNumberFor("  Süd-A 12/b ", "c2", clients), "Süd-A 12/b");
    for (const empty of ["", "   ", null, undefined]) assert.equal(customerNumberFor(empty, "c2", clients), undefined);
  });

  it("refuses a number that another client has, whatever the case", () => {
    assert.throws(() => customerNumberFor("K-7", "c2", clients), /K-7.*Beispiel GmbH/);
    assert.throws(() => customerNumberFor(" k-7 ", "c2", clients), /Beispiel GmbH/);
    assert.equal(customerNumberFor("K-7", "c1", clients), "K-7", "a client keeps its own number");
  });

  it("refuses more than 64 characters and text that is not text", () => {
    assert.equal(customerNumberFor("x".repeat(64), "c2", clients).length, 64);
    assert.throws(() => customerNumberFor("x".repeat(65), "c2", clients), /64/);
    assert.throws(() => customerNumberFor(7, "c2", clients), /Kundennummer/);
  });
});

describe("Customer numbers: own number range", () => {
  const range = { customer_number_pattern: "K-{####}", next_customer_number: 100 };

  it("gives no automatic number until a format is set", () => {
    assert.equal(getNextCustomerNumber({ company: {}, clients: [] }, day), "");
    assert.equal(getNextCustomerNumber({ company: { invoice_number_pattern: "RE-{YYYY}-{###}", next_invoice_number: 8 }, clients: [] }, day), "");
  });

  it("starts at the configured number and goes on after the highest one", () => {
    assert.equal(getNextCustomerNumber({ company: range, clients: [] }, day), "K-0100");
    assert.equal(getNextCustomerNumber({ company: range, clients: [client({ customer_number: "K-0240" }), client({ customer_number: "VIP" })] }, day), "K-0241");
    assert.equal(getNextCustomerNumber({ company: { customer_number_pattern: "{YYYY}-{NR}" }, clients: [client({ customer_number: "2026-9" })] }, day), "2027-10", "the count goes on in a new year");
  });

  it("does not hand out the number of a deleted client again", () => {
    const own = { ...range };
    advanceCustomerNumberCounter(own, "K-0100");
    assert.equal(getNextCustomerNumber({ company: own, clients: [] }, day), "K-0101");
    advanceCustomerNumberCounter(own, "VIP");
    advanceCustomerNumberCounter(own, "K-0005");
    assert.equal(own.next_customer_number, 101, "a number outside the range or below the count changes nothing");
  });

  it("numbers clients without a number on request, oldest first, and keeps given numbers", () => {
    const clients = [client({ id: "new", created_at: 3 }), client({ id: "own", customer_number: "VIP", created_at: 2 }), client({ id: "old", created_at: 1 })];
    const own = { ...range };
    const result = assignMissingCustomerNumbers({ company: own, clients }, day);
    assert.deepEqual(result.map((c) => [c.id, c.customer_number]), [["new", "K-0101"], ["own", "VIP"], ["old", "K-0100"]]);
    assert.equal(own.next_customer_number, 102);
    assert.equal(clients[0].customer_number, undefined, "the given list is not changed");
    assert.throws(() => assignMissingCustomerNumbers({ company: {}, clients }, day), /Format/);
  });
});

describe("Customer numbers: printed documents", () => {
  const print = (ui, options) => ui.renderDocument({ company, doc: invoice(), ...options });
  for (const template of ["classic", "modern", "minimal"]) {
    it(`${template}: on invoices, credit notes and offers, and only when set`, async () => {
      const ui = loadUi();
      const offer = { ...invoice({ id: "off-1", status: "sent" }), offer_number: "AN-2027-001", valid_until: "2027-02-01" };
      for (const options of [{}, { doc: invoice({ document_type: "credit_note" }) }, { kind: "offer", doc: offer }]) {
        const numbered = textOf(await print(ui, { template, ...options, clients: [client({ customer_number: "K-<7>" })] }));
        assert.match(numbered, /Kundennummer:?\s+K-<7>/);
        const without = await print(ui, { template, ...options, clients: [client()] });
        assert.doesNotMatch(without, /Kundennummer/);
        assert.equal(await print(ui, { template, ...options, clients: [client({ customer_number: "" })] }), without);
      }
    });
  }

  it("on payment reminders", () => {
    const ui = loadUi();
    const letter = (c) => ui.run("getDunningLetterHtml(__input.inv, __input.notice, __input.company, __input.c)", {
      inv: invoice(), company, c, notice: { level: 1, notice_number: "MA-1", issue_date: "2027-02-01", fee: 0, due_date: "2027-02-10" },
    });
    assert.match(textOf(letter(client({ customer_number: "K-7" }))), /Kundennummer:\s+K-7/);
    assert.doesNotMatch(letter(client()), /Kundennummer/);
  });
});

describe("Customer numbers: e-invoice (BT-46)", () => {
  const buyer = (xml) => xml.match(/<ram:BuyerTradeParty>([\s\S]*?)<\/ram:BuyerTradeParty>/)[1].replace(/>\s+</g, "><").trim();
  for (const [name, generate] of [["XRechnung", generateXRechnungXML], ["ZUGFeRD", generateZugferdXML]]) {
    it(`${name}: writes the number as buyer identifier before the name`, () => {
      const xml = generate(invoice(), company, client({ customer_number: "K&7" }));
      assertCiiXsd(xml);
      assert.match(buyer(xml), /^<ram:ID>K&amp;7<\/ram:ID><ram:Name>Beispiel GmbH<\/ram:Name>/);
    });
    it(`${name}: a buyer identifier entered for the e-invoice comes first, and nothing changes without a number`, () => {
      const gln = { value: "4012345000009", scheme: "0088" };
      assert.equal(
        generate(invoice(), company, client({ customer_number: "K-7", buyer_identifier: gln })),
        generate(invoice(), company, client({ buyer_identifier: gln })));
      const xml = generate(invoice(), company, client());
      assert.match(buyer(xml), /^<ram:Name>/);
      assert.equal(generate(invoice(), company, client({ customer_number: "" })), xml);
    });
  }
});

describe("Customer numbers: import, backup and search", () => {
  const importInto = (target, payload) => {
    const { updatedStore, result } = executeMigrationImport(target, payload);
    validateStore(updatedStore);
    return { clients: updatedStore.clients, company: updatedStore.company, result };
  };
  const emptyStore = (patch = {}) => ({ ...getDefaultStore(), clients: [], invoices: [], offers: [], ...patch });
  const numbers = (clients) => Object.fromEntries(clients.map((c) => [c.name, c.customer_number]));

  it("takes over the customer number column of a CSV file", () => {
    const rows = parseCsvTextToRows("Kundennummer;Firma;Ort\n10042;Beispiel GmbH;Köln\nA-7;Muster AG;Berlin\n;Ohne Nummer KG;Bonn");
    const mapping = autoDetectColumnMapping(rows.headers, "clients");
    const { clients } = importInto(emptyStore(), { clients: mapRowsToClients(rows.rows, mapping) });
    assert.deepEqual(numbers(clients), { "Beispiel GmbH": "10042", "Muster AG": "A-7", "Ohne Nummer KG": undefined });
  });

  it("imports a client whose number is taken without the number and says so", () => {
    const target = emptyStore({ clients: [client({ customer_number: "K-7" })] });
    const { clients, result } = importInto(target, { clients: [{ name: "Muster AG", customer_number: "k-7" }] });
    assert.deepEqual(numbers(clients), { "Beispiel GmbH": "K-7", "Muster AG": undefined });
    assert.equal(result.clients.inserted, 1);
    assert.match(result.errors.join("\n"), /Muster AG.*k-7.*Beispiel GmbH/);
  });

  it("survives the portable backup together with the number range", () => {
    const source = emptyStore({ clients: [client({ customer_number: "K-7" })] });
    Object.assign(source.company, { customer_number_pattern: "K-{###}", next_customer_number: 8 });
    validateStore(source);
    const bundle = JSON.parse(JSON.stringify(createRechlyBackupBundle(source)));
    const restored = importInto(emptyStore(), bundle);
    assert.deepEqual(numbers(restored.clients), { "Beispiel GmbH": "K-7" });
    assert.deepEqual([restored.company.customer_number_pattern, restored.company.next_customer_number], ["K-{###}", 8]);
    assert.equal("customer_number" in createRechlyBackupBundle(emptyStore({ clients: [client()] })).clients[0], false);
  });

  it("refuses a store with a customer number that is not text", () => {
    assert.throws(() => validateStore(emptyStore({ clients: [client({ customer_number: 7 })] })));
  });

  it("is found in the client list and the search window", () => {
    const ui = loadUi();
    ui.run("currentStore = { ...currentStore, company: {}, clients: __input, invoices: [], offers: [], products: [], expenses: [] }; listState.clients.term = 'k-7';",
      [client({ customer_number: "K-7" }), client({ id: "c2", name: "Muster AG" })]);
    const list = textOf(ui.run("clientResultsHtml()"));
    assert.match(list, /Beispiel GmbH/);
    assert.match(list, /K-7/);
    assert.doesNotMatch(list, /Muster AG/);
    const entry = ui.run("paletteEntries()").find((e) => e.title === "Beispiel GmbH");
    assert.match(entry.keywords, /K-7/);
  });
});
