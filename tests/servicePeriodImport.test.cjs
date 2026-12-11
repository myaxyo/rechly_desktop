"use strict";
// A9: CSV import of the service period end date; JSON export keeps delivery_date_until.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  parseServicePeriod,
  parseCsvTextToRows,
  autoDetectColumnMapping,
  mapRowsToInvoices,
  mapRowsToInvoicesWithIssues,
  executeMigrationImport,
  createRechlyBackupBundle,
  INVOICE_FIELD_DEFINITIONS,
} = require("../out/migration");
const { getDefaultStore } = require("../out/storeDefaults");
const { validateStore } = require("../out/storageValidation");
const { validateInvoice } = require("../out/invoiceValidation");
const { generateXRechnungXML, generateZugferdXML } = require("../out/eRechnung");
const { assertCiiXsd } = require("./ciiXsd.cjs");

describe("A9: parseServicePeriod", () => {
  const october = { start: "2026-10-01", end: "2026-10-31" };
  it("parses ranges written in one column", () => {
    for (const text of [
      "01.10.2026-31.10.2026",
      "01.10.2026 - 31.10.2026",
      "01.10.2026 – 31.10.2026",
      "01.10.2026—31.10.2026",
      "2026-10-01/2026-10-31",
      "2026-10-01 - 2026-10-31",
      "1.10.2026 bis 31.10.2026",
      "20261001-20261031",
    ]) {
      assert.deepEqual({ ...parseServicePeriod(text) }, october, text);
    }
  });
  it("expands whole months to the first and last day", () => {
    for (const text of ["2026-10", "10/2026", "10.2026", "Oktober 2026", "oktober 2026", "Okt. 2026", "Okt 2026", "October 2026"]) {
      assert.deepEqual({ ...parseServicePeriod(text) }, october, text);
    }
    assert.deepEqual({ ...parseServicePeriod("Februar 2028") }, { start: "2028-02-01", end: "2028-02-29" }, "leap year");
    assert.deepEqual({ ...parseServicePeriod("2028-02") }, { start: "2028-02-01", end: "2028-02-29" }, "leap year ISO");
    assert.deepEqual({ ...parseServicePeriod("02/2027") }, { start: "2027-02-01", end: "2027-02-28" });
    assert.deepEqual({ ...parseServicePeriod("März 2026") }, { start: "2026-03-01", end: "2026-03-31" });
    assert.deepEqual({ ...parseServicePeriod("Dezember 2026") }, { start: "2026-12-01", end: "2026-12-31" });
  });
  it("keeps single dates and rejects unknown or impossible values", () => {
    assert.deepEqual({ ...parseServicePeriod("05.10.2026") }, { start: "2026-10-05" });
    assert.deepEqual({ ...parseServicePeriod("2026-10-05") }, { start: "2026-10-05" });
    for (const text of ["", "Herbst 2026", "31.02.2026", "13/2026", "2026-13", "01.10.2026-31.02.2026", "Oktober"]) {
      assert.equal(parseServicePeriod(text), null, text);
    }
  });
});

describe("A9: CSV mapping and preview", () => {
  it("offers a mappable 'Leistungszeitraum bis' field with the requested aliases", () => {
    const field = INVOICE_FIELD_DEFINITIONS.find((f) => f.key === "delivery_date_until");
    assert.equal(field.labelDe, "Leistungszeitraum bis");
    for (const alias of ["leistungszeitraum bis", "leistungsende", "bis", "service period end"]) assert.ok(field.aliases.includes(alias), alias);
    for (const [start, end] of [["Leistungszeitraum von", "Leistungszeitraum bis"], ["Leistungsdatum", "Leistungsende"], ["Leistungszeitraum", "Bis"], ["Service date", "Service period end"]]) {
      const mapping = autoDetectColumnMapping(["Rechnungsnummer", "Rechnungsdatum", start, end, "Kunde", "Nettobetrag"], "invoices");
      assert.equal(mapping.delivery_date, start, `${start} → delivery_date`);
      assert.equal(mapping.delivery_date_until, end, `${end} → delivery_date_until`);
    }
  });

  function importCsv(lines) {
    const parsed = parseCsvTextToRows(lines.join("\n"));
    const mapping = autoDetectColumnMapping(parsed.headers, "invoices");
    return mapRowsToInvoicesWithIssues(parsed.rows, mapping);
  }

  it("reads start and end from two columns and periods/months from one column", () => {
    const { invoices, invalidRows } = importCsv([
      "Rechnungsnummer;Rechnungsdatum;Leistungszeitraum von;Leistungszeitraum bis;Kunde;Nettobetrag;Steuersatz",
      "RE-1;05.11.2026;01.10.2026;31.10.2026;Beispiel GmbH;100,00;19",
      "RE-2;05.11.2026;01.10.2026 – 31.10.2026;;Beispiel GmbH;100,00;19",
      "RE-3;05.11.2026;Oktober 2026;;Beispiel GmbH;100,00;19",
      "RE-4;05.11.2026;10/2026;;Beispiel GmbH;100,00;19",
      "RE-5;05.11.2026;2026-10-01/2026-10-31;;Beispiel GmbH;100,00;19",
      "RE-6;05.11.2026;01.10.2026;2026-10;Beispiel GmbH;100,00;19",
      "RE-7;05.11.2026;15.10.2026;;Beispiel GmbH;100,00;19",
    ]);
    assert.deepEqual(invalidRows, []);
    for (const number of ["RE-1", "RE-2", "RE-3", "RE-4", "RE-5", "RE-6"]) {
      const inv = invoices.find((i) => i.invoice_number === number);
      assert.equal(inv.delivery_date, "2026-10-01", number);
      assert.equal(inv.delivery_date_until, "2026-10-31", number);
    }
    const single = invoices.find((i) => i.invoice_number === "RE-7");
    assert.equal(single.delivery_date, "2026-10-15");
    assert.equal("delivery_date_until" in single, false);
  });

  it("rejects an end before the start with a clear preview error", () => {
    const { invoices, invalidRows } = importCsv([
      "Rechnungsnummer;Rechnungsdatum;Leistungszeitraum von;Leistungszeitraum bis;Kunde;Nettobetrag",
      "RE-8;05.11.2026;31.10.2026;01.10.2026;Beispiel GmbH;100,00",
      "RE-9;05.11.2026;01.10.2026;irgendwann;Beispiel GmbH;100,00",
      "RE-10;05.11.2026;01.10.2026;31.10.2026;Beispiel GmbH;100,00",
    ]);
    assert.deepEqual(invoices.map((i) => i.invoice_number), ["RE-10"]);
    assert.equal(invalidRows.length, 2);
    assert.match(invalidRows[0].reason, /Zeile 2 \(Rechnung RE-8\): Leistungszeitraum: Das Ende \(01\.10\.2026\) liegt vor dem Beginn \(31\.10\.2026\)\./);
    assert.match(invalidRows[1].reason, /Zeile 3 \(Rechnung RE-9\): Leistungszeitraum bis „irgendwann“ ist kein gültiges Datum\./);
    assert.equal(mapRowsToInvoices(
      parseCsvTextToRows("Rechnungsnummer;Rechnungsdatum;Leistungszeitraum von;Leistungszeitraum bis;Kunde;Nettobetrag\nRE-8;05.11.2026;31.10.2026;01.10.2026;Beispiel GmbH;100,00").rows,
      { invoice_number: "Rechnungsnummer", issue_date: "Rechnungsdatum", delivery_date: "Leistungszeitraum von", delivery_date_until: "Leistungszeitraum bis", client_name: "Kunde", subtotal: "Nettobetrag" },
    ).length, 0);
  });

  it("imported invoices store the period and write BillingSpecifiedPeriod start+end in CII order", () => {
    const { invoices } = importCsv([
      "Rechnungsnummer;Rechnungsdatum;Leistungszeitraum;Kunde;Nettobetrag;Steuersatz",
      "RE-11;05.03.2028;Februar 2028;Beispiel GmbH;100,00;19",
    ]);
    const store = getDefaultStore();
    const { updatedStore } = executeMigrationImport(store, { invoices });
    validateStore(updatedStore);
    const imported = updatedStore.invoices.find((i) => i.invoice_number === "RE-11");
    assert.equal(imported.delivery_date, "2028-02-01");
    assert.equal(imported.delivery_date_until, "2028-02-29");
    const client = updatedStore.clients.find((c) => c.id === imported.client_id);
    const valid = validateInvoice(imported, [], [client.id]);
    for (const xml of [generateXRechnungXML(valid, updatedStore.company, client), generateZugferdXML(valid, updatedStore.company, client)]) {
      assert.match(xml, /<ram:BillingSpecifiedPeriod><ram:StartDateTime><udt:DateTimeString format="102">20280201<\/udt:DateTimeString><\/ram:StartDateTime><ram:EndDateTime><udt:DateTimeString format="102">20280229<\/udt:DateTimeString><\/ram:EndDateTime><\/ram:BillingSpecifiedPeriod>/);
      assertCiiXsd(xml);
    }
  });
});

describe("A9: JSON export keeps delivery_date_until", () => {
  it("round-trips the header and line service periods", () => {
    const store = getDefaultStore();
    Object.assign(store.invoices[0], { delivery_date: "2026-10-01", delivery_date_until: "2026-10-31" });
    Object.assign(store.invoices[0].items[0], { delivery_date: "2026-10-01", delivery_date_until: "2026-10-15" });
    const bundle = JSON.parse(JSON.stringify(createRechlyBackupBundle(store)));
    assert.equal(bundle.invoices[0].delivery_date, "2026-10-01");
    assert.equal(bundle.invoices[0].delivery_date_until, "2026-10-31");
    assert.equal(bundle.invoices[0].items[0].delivery_date_until, "2026-10-15");

    const target = getDefaultStore();
    target.invoices = [];
    const { updatedStore } = executeMigrationImport(target, { invoices: bundle.invoices });
    validateStore(updatedStore);
    const restored = updatedStore.invoices[0];
    assert.equal(restored.delivery_date, "2026-10-01");
    assert.equal(restored.delivery_date_until, "2026-10-31");
    assert.equal(restored.items[0].delivery_date, "2026-10-01");
    assert.equal(restored.items[0].delivery_date_until, "2026-10-15");
  });
  it("ignores an end date before the start on import", () => {
    const target = getDefaultStore();
    target.invoices = [];
    const { updatedStore } = executeMigrationImport(target, {
      invoices: [{ invoice_number: "RE-X", issue_date: "2026-11-05", due_date: "2026-11-19", delivery_date: "2026-10-31", delivery_date_until: "2026-10-01", status: "sent", client_name: "Beispiel GmbH", subtotal: 100, total_vat: 19, total_gross: 119, items: [] }],
    });
    assert.equal("delivery_date_until" in updatedStore.invoices[0], false);
  });
});
