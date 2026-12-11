"use strict";
// A2: German number format in PDFs/preview (1.540,00 €); XML stays dot-decimal.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi, textOf } = require("./uiHarness.cjs");
const { generateXRechnungXML, generateZugferdXML } = require("../out/eRechnung");

const NBSP = " ";

describe("A2: formatPdfAmount / formatPdfQuantity", () => {
  const { ctx } = loadUi();
  it("formats amounts in de-DE with two decimals and the euro sign", () => {
    for (const [input, expected] of [
      [0, "0,00 €"],
      [524.79, "524,79 €"],
      [1524.79, "1.524,79 €"],
      [1540, "1.540,00 €"],
      [1234567.8, "1.234.567,80 €"],
      [-10, "−10,00 €"],
      [-1524.79, "−1.524,79 €"],
      [-0.001, "0,00 €"],
      [Number.NaN, "0,00 €"],
      ["abc", "0,00 €"],
    ]) {
      assert.equal(ctx.formatPdfAmount(input), expected.replace(" €", `${NBSP}€`), String(input));
    }
  });

  it("formats quantities in de-DE with up to three decimals and no trailing zeros", () => {
    for (const [input, expected] of [
      [3500, "3.500"],
      [1.5, "1,5"],
      [1, "1"],
      [0.125, "0,125"],
      [2.5, "2,5"],
      [1.0004, "1"],
    ]) {
      assert.equal(ctx.formatPdfQuantity(input), expected, String(input));
    }
    assert.equal(ctx.formatPdfQuantity("<b>"), "&lt;b&gt;", "non-numeric quantities are escaped");
  });
});

describe("A2: all templates print German amounts and quantities", () => {
  const company = { name: "Muster Design Studio", city: "Berlin", bank_iban: "DE89370400440532013000" };
  const client = { id: "client-1", name: "Beispiel GmbH", city: "Köln" };
  const doc = {
    id: "inv-1",
    invoice_number: "RE-2026-010",
    client_id: "client-1",
    issue_date: "2026-12-01",
    due_date: "2026-12-15",
    status: "draft",
    items: [
      { description: "Übersetzung", quantity: 3500, unit_of_measure: "Wort", price: 0.44, tax_rate_percent: 19 },
      { description: "Lektorat", quantity: 1.5, unit_of_measure: "Stunde", price: 60, tax_rate_percent: 19 },
    ],
    subtotal: 1630,
    total_vat: 309.7,
    total_gross: 1939.7,
  };
  for (const template of ["classic", "modern", "minimal"]) {
    it(`${template}`, async () => {
      const ui = loadUi();
      const text = textOf(await ui.renderDocument({ doc, company, clients: [client], template }));
      assert.ok(text.includes(`1.540,00${NBSP}€`), "line total 1.540,00 €");
      assert.ok(text.includes(`1.630,00${NBSP}€`), "net total 1.630,00 €");
      assert.ok(text.includes(`1.939,70${NBSP}€`), "gross total 1.939,70 €");
      assert.ok(text.includes(`0,44${NBSP}€`), "unit price 0,44 €");
      assert.match(text, /3\.500 Wort/);
      assert.match(text, /1,5 Stunde/);
      assert.doesNotMatch(text, /\d\.\d{2}\s?€/, "no dot-decimal amounts left");
    });
  }
});

describe("A2: XML amounts are unchanged (dot decimal, no grouping)", () => {
  it("writes 1540.00, not 1.540,00", () => {
    const invoice = {
      id: "inv-1",
      invoice_number: "RE-2026-010",
      issue_date: "2026-12-01",
      due_date: "2026-12-15",
      status: "sent",
      items: [{ description: "Übersetzung", quantity: 3500, unit_of_measure: "Stück", price: 0.44, tax_rate_percent: 19 }],
    };
    const company = { name: "Muster Design Studio", vat_id: "DE123456789", city: "Berlin", postal_code: "10115", address_line1: "Musterstraße 1", bank_iban: "DE89370400440532013000" };
    const client = { name: "Beispiel GmbH", city: "Köln", postal_code: "50667", address_line1: "Beispielweg 2" };
    for (const xml of [generateXRechnungXML(invoice, company, client), generateZugferdXML(invoice, company, client)]) {
      assert.match(xml, /<ram:LineTotalAmount>1540\.00<\/ram:LineTotalAmount>/);
      assert.match(xml, /<ram:GrandTotalAmount>1832\.60<\/ram:GrandTotalAmount>/);
      assert.match(xml, /<ram:BilledQuantity unitCode="H87">3500<\/ram:BilledQuantity>/);
      assert.doesNotMatch(xml, /1\.540|1540,00|3\.500/);
    }
  });
});
