"use strict";
// A9: CSV import of the service period end date; JSON export keeps delivery_date_until.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  parseServicePeriod,
  parseEInvoiceXmlForMigration,
  eInvoiceToMigrationInvoice,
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
      "2026/10/01-2026/10/31",
      "01/10/2026 - 31/10/2026",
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
    assert.deepEqual({ ...parseServicePeriod("2026/10/05") }, { start: "2026-10-05" });
    assert.deepEqual({ ...parseServicePeriod("05/10/2026") }, { start: "2026-10-05" });
    for (const text of ["", "Herbst 2026", "31.02.2026", "13/2026", "2026-13", "01.10.2026-31.02.2026", "Oktober", "2026/02/31", "31/02/2026"]) {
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

describe("CSV import keeps the service date of each line", () => {
  const HEAD = "Rechnungsnummer;Rechnungsdatum;Leistungszeitraum von;Leistungszeitraum bis;Kunde;Beschreibung;Nettobetrag;Steuersatz";
  function importCsv(lines) {
    const parsed = parseCsvTextToRows([HEAD, ...lines].join("\n"));
    return mapRowsToInvoicesWithIssues(parsed.rows, autoDetectColumnMapping(parsed.headers, "invoices"));
  }
  const row = (number, from, until, text = "Beratung") => `${number};05.11.2026;${from};${until};Beispiel GmbH;${text};100,00;19`;
  const period = ({ delivery_date, delivery_date_until }) => [delivery_date, delivery_date_until];

  it("keeps a range, a single date and a whole month on their own lines and spans the invoice period over all of them", () => {
    const { invoices, invalidRows } = importCsv([
      row("RE-20", "10.10.2026", "12.10.2026"),
      row("RE-20", "05.10.2026", ""),
      row("RE-20", "September 2026", ""),
    ]);
    assert.deepEqual(invalidRows, []);
    assert.equal(invoices.length, 1);
    assert.deepEqual(invoices[0].items.map(period), [
      ["2026-10-10", "2026-10-12"],
      ["2026-10-05", undefined],
      ["2026-09-01", "2026-09-30"],
    ]);
    assert.deepEqual(period(invoices[0]), ["2026-09-01", "2026-10-12"]);
  });

  it("spans different single dates and keeps one common date as a single date", () => {
    const { invoices } = importCsv([
      row("RE-21", "07.10.2026", ""),
      row("RE-21", "05.10.2026", ""),
      row("RE-22", "05.10.2026", ""),
      row("RE-22", "05.10.2026", ""),
      row("RE-23", "01.10.2026", "31.10.2026"),
      row("RE-23", "01.10.2026", "31.10.2026"),
    ]);
    const [different, sameDay, samePeriod] = invoices;
    assert.deepEqual(period(different), ["2026-10-05", "2026-10-07"]);
    assert.deepEqual(period(sameDay), ["2026-10-05", undefined]);
    assert.equal("delivery_date_until" in sameDay, false);
    assert.deepEqual(period(samePeriod), ["2026-10-01", "2026-10-31"]);
  });

  it("leaves lines without a date empty; the invoice period comes from the dated lines, else from the invoice date", () => {
    const { invoices } = importCsv([
      row("RE-24", "", ""),
      row("RE-24", "05.10.2026", "06.10.2026"),
      row("RE-25", "", "-"),
    ]);
    const [partly, none] = invoices;
    assert.deepEqual(partly.items.map(period), [[undefined, undefined], ["2026-10-05", "2026-10-06"]]);
    assert.deepEqual(period(partly), ["2026-10-05", "2026-10-06"]);
    assert.equal("delivery_date" in partly.items[0], false);
    assert.deepEqual(period(none), ["2026-11-05", undefined]);
    assert.deepEqual(period(none.items[0]), [undefined, undefined]);
  });

  it("reports an invalid date on any row with its row number and leaves that invoice out", () => {
    const { invoices, invalidRows } = importCsv([
      row("RE-26", "01.10.2026", "31.10.2026"),
      row("RE-26", "01.10.2026", "32.10.2026"),
      row("RE-27", "01.10.2026", ""),
      row("RE-27", "31.02.2026", ""),
      row("RE-28", "05.10.2026", ""),
    ]);
    assert.deepEqual(invoices.map((i) => i.invoice_number), ["RE-28"]);
    assert.deepEqual(invalidRows.map((r) => r.rowNumber), [3, 5]);
    assert.match(invalidRows[0].reason, /Zeile 3 \(Rechnung RE-26\): Leistungszeitraum bis „32\.10\.2026“ ist kein gültiges Datum\./);
    assert.match(invalidRows[1].reason, /Zeile 5 \(Rechnung RE-27\): Leistungsdatum „31\.02\.2026“ ist kein gültiges Datum\./);
  });

  it("keeps the line dates through import, validation (editing), backup and restore and writes them to both e-invoices", () => {
    const { invoices } = importCsv([row("RE-29", "01.10.2026", "15.10.2026"), row("RE-29", "20.10.2026", "")]);
    const first = executeMigrationImport({ ...getDefaultStore(), invoices: [], clients: [] }, { invoices }).updatedStore;
    const bundle = JSON.parse(JSON.stringify(createRechlyBackupBundle(first)));
    const second = executeMigrationImport({ ...getDefaultStore(), invoices: [], clients: [] }, { clients: bundle.clients, invoices: bundle.invoices }).updatedStore;
    for (const store of [first, second]) {
      const stored = validateStore(store).invoices[0];
      assert.deepEqual(stored.items.map(period), [["2026-10-01", "2026-10-15"], ["2026-10-20", undefined]]);
      assert.deepEqual(period(stored), ["2026-10-01", "2026-10-20"]);
      const client = store.clients[0];
      const edited = validateInvoice({ ...stored, notes: "geändert" }, [], [client.id]);
      assert.deepEqual(edited.items.map(period), stored.items.map(period));
      for (const xml of [generateXRechnungXML(edited, store.company, client), generateZugferdXML(edited, store.company, client)]) {
        const lines = xml.match(/<ram:IncludedSupplyChainTradeLineItem>[\s\S]*?<\/ram:IncludedSupplyChainTradeLineItem>/g);
        assert.match(lines[0], /<ram:BillingSpecifiedPeriod><ram:StartDateTime>.*20261001.*<\/ram:StartDateTime><ram:EndDateTime>.*20261015/);
        assert.match(lines[1], /<ram:BillingSpecifiedPeriod><ram:StartDateTime>.*20261020.*<\/ram:StartDateTime><\/ram:BillingSpecifiedPeriod>/);
        assertCiiXsd(xml);
      }
    }
  });
});

describe("importing your own e-invoice files keeps the service dates", () => {
  function importXml(xml) {
    const target = getDefaultStore();
    target.invoices = [];
    const invoice = eInvoiceToMigrationInvoice(parseEInvoiceXmlForMigration(xml), "Importierter Kunde");
    const { updatedStore } = executeMigrationImport(target, { invoices: [invoice] });
    validateStore(updatedStore);
    return updatedStore.invoices[0];
  }
  const dates = ({ delivery_date, delivery_date_until }) => [delivery_date, delivery_date_until];

  it("reads the dates of XRechnung and ZUGFeRD files written by Rechly", () => {
    const store = getDefaultStore();
    const invoice = store.invoices[0];
    const client = store.clients.find((c) => c.id === invoice.client_id);
    invoice.issue_date = "2026-11-05";
    invoice.items = [invoice.items[0], { ...invoice.items[0], id: "item-b" }, { ...invoice.items[0], id: "item-c" }];
    for (const write of [generateXRechnungXML, generateZugferdXML]) {
      Object.assign(invoice, { delivery_date: "2026-10-01", delivery_date_until: "2026-10-31" });
      Object.assign(invoice.items[0], { delivery_date: "2026-10-01", delivery_date_until: "2026-10-15" });
      Object.assign(invoice.items[1], { delivery_date: "2026-10-31", delivery_date_until: undefined });
      const period = importXml(write(invoice, store.company, client));
      assert.equal(period.issue_date, "2026-11-05");
      assert.deepEqual(dates(period), ["2026-10-01", "2026-10-31"]);
      assert.deepEqual(period.items.map(dates), [["2026-10-01", "2026-10-15"], ["2026-10-31", undefined], [undefined, undefined]]);

      Object.assign(invoice, { delivery_date: "2026-10-20", delivery_date_until: undefined });
      for (const item of invoice.items) Object.assign(item, { delivery_date: undefined, delivery_date_until: undefined });
      assert.deepEqual(dates(importXml(write(invoice, store.company, client))), ["2026-10-20", undefined]);
    }
  });

  it("reads the dates of UBL files and uses the invoice date when there is none", () => {
    const ubl = (header, line = "") => `<?xml version="1.0"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
<cbc:ID>RE-UBL-1</cbc:ID><cbc:IssueDate>2026-11-05</cbc:IssueDate>${header}
<cac:AccountingCustomerParty><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>Beispiel GmbH</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>
<cac:InvoiceLine><cbc:InvoicedQuantity unitCode="HUR">1</cbc:InvoicedQuantity><cbc:LineExtensionAmount>100.00</cbc:LineExtensionAmount>${line}<cac:Item><cbc:Name>Beratung</cbc:Name><cac:ClassifiedTaxCategory><cbc:Percent>19</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount>100.00</cbc:PriceAmount></cac:Price></cac:InvoiceLine>
</Invoice>`;
    const period = "<cac:InvoicePeriod><cbc:StartDate>2026-10-01</cbc:StartDate><cbc:EndDate>2026-10-31</cbc:EndDate></cac:InvoicePeriod>";
    const delivery = "<cac:Delivery><cbc:ActualDeliveryDate>2026-10-31</cbc:ActualDeliveryDate></cac:Delivery>";
    const both = importXml(ubl(period + delivery, period));
    assert.deepEqual(dates(both), ["2026-10-01", "2026-10-31"]);
    assert.deepEqual(dates(both.items[0]), ["2026-10-01", "2026-10-31"]);
    assert.deepEqual(dates(importXml(ubl(delivery))), ["2026-10-31", undefined]);
    assert.deepEqual(dates(importXml(ubl(period.replace("2026-10-31", "2026-10-01")))), ["2026-10-01", undefined], "a period of one day is a single date");
    assert.deepEqual(dates(importXml(ubl(""))), ["2026-11-05", undefined]);
    assert.deepEqual(dates(importXml(ubl(period.replace("2026-10-31", "2026-09-30")))), ["2026-11-05", undefined], "a period that ends before it starts is ignored");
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
