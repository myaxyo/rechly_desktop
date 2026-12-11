"use strict";
// A3: "19 %" with a (non-breaking) space and the VAT rate once in the totals.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi, textOf } = require("./uiHarness.cjs");

const NBSP = " ";
const company = { name: "Muster Design Studio", city: "Berlin" };
const client = { id: "client-1", name: "Beispiel GmbH", city: "Köln" };
const invoice = (items, patch = {}) => ({
  id: "inv-1",
  invoice_number: "RE-2026-020",
  client_id: "client-1",
  issue_date: "2026-12-01",
  due_date: "2026-12-15",
  status: "draft",
  items,
  ...patch,
});

describe("A3: VAT rate notes and totals", () => {
  for (const template of ["classic", "modern", "minimal"]) {
    it(`${template}: single rate → no per-line note, one "Umsatzsteuer 19 %" totals row`, async () => {
      const ui = loadUi();
      const doc = invoice(
        [
          { description: "Beratung", quantity: 2, price: 100, tax_rate_percent: 19 },
          { description: "Konzept", quantity: 1, price: 50, tax_rate_percent: 19 },
        ],
        { subtotal: 250, total_vat: 47.5, total_gross: 297.5 },
      );
      const text = textOf(await ui.renderDocument({ doc, company, clients: [client], template }));
      assert.doesNotMatch(text, /USt\./, "no per-line VAT note");
      assert.ok(text.includes(`Umsatzsteuer 19${NBSP}%`), "rate in the totals row");
      assert.ok(text.includes(`47,50${NBSP}€`));
      assert.doesNotMatch(text, /\d%/, "never a percent sign without a space");
      assert.doesNotMatch(text, /MwSt\./);
    });

    it(`${template}: mixed rates → per-line notes and one totals row per rate`, async () => {
      const ui = loadUi();
      const doc = invoice(
        [
          { description: "Beratung", quantity: 1, price: 100, tax_rate_percent: 19 },
          { description: "Fachbuch", quantity: 2, price: 20, tax_rate_percent: 7 },
        ],
        { subtotal: 140, total_vat: 21.8, total_gross: 161.8 },
      );
      const text = textOf(await ui.renderDocument({ doc, company, clients: [client], template }));
      assert.ok(text.includes(`19${NBSP}% USt.`));
      assert.ok(text.includes(`7${NBSP}% USt.`));
      const seven = text.indexOf(`Umsatzsteuer 7${NBSP}%`);
      const nineteen = text.indexOf(`Umsatzsteuer 19${NBSP}%`);
      assert.ok(seven > 0 && nineteen > seven, "one row per rate, ascending");
      assert.ok(text.includes(`2,80${NBSP}€`), "7 % VAT of 40,00 €");
      assert.ok(text.includes(`19,00${NBSP}€`), "19 % VAT of 100,00 €");
      assert.doesNotMatch(text, /\d%/);
    });

    it(`${template}: small business stays as before (no VAT rows or notes)`, async () => {
      const ui = loadUi();
      const doc = invoice([{ description: "Beratung", quantity: 1, price: 100, tax_rate_percent: 0 }], { subtotal: 100, total_vat: 0, total_gross: 100 });
      const html = await ui.renderDocument({ doc, company: { ...company, is_small_business: true }, clients: [client], template });
      const text = textOf(html);
      assert.doesNotMatch(text, /Umsatzsteuer \d|USt\./);
      if (template !== "minimal") assert.match(text, /§ 19 UStG/);
    });

    it(`${template}: discount lines and percentage discounts use "10 % Rabatt"`, async () => {
      const ui = loadUi();
      const doc = invoice(
        [
          { description: "Übersetzung", quantity: 1, price: 100, tax_rate_percent: 19, discount_percent: 10 },
          { description: "Treuerabatt", quantity: 1, unit_of_measure: "Pauschal", price: -10, tax_rate_percent: 19, is_discount: true },
        ],
        { subtotal: 80, total_vat: 15.2, total_gross: 95.2 },
      );
      const text = textOf(await ui.renderDocument({ doc, company, clients: [client], template }));
      assert.ok(text.includes(`10${NBSP}% Rabatt`));
      assert.ok(text.includes(`Umsatzsteuer 19${NBSP}%`));
      assert.ok(text.includes(`15,20${NBSP}€`));
      assert.doesNotMatch(text, /USt\./, "single rate incl. discount line → no per-line note");
      assert.doesNotMatch(text, /\d%/);
    });
  }
});
