"use strict";
// A5: Modern and Minimal use the same pinned-footer structure as DIN 5008 Klassisch.
// The print/PDF geometry itself is checked in tests/pinnedFooter.electron.cjs.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadUi } = require("./uiHarness.cjs");

const company = { name: "Muster Design Studio", city: "Berlin", bank_iban: "DE89370400440532013000", show_payment_qr: true };
const client = { id: "client-1", name: "Beispiel GmbH", city: "Köln" };
const invoice = {
  id: "inv-1",
  invoice_number: "RE-2026-050",
  client_id: "client-1",
  issue_date: "2026-12-11",
  due_date: "2026-12-25",
  status: "sent",
  items: [{ description: "Beratung", quantity: 1, price: 100, tax_rate_percent: 19 }],
  subtotal: 100,
  total_vat: 19,
  total_gross: 119,
};

describe("A5: pinned footer layout in Modern and Minimal", () => {
  for (const template of ["modern", "minimal"]) {
    it(`${template}: content in a page frame with a repeating footer spacer, footer outside of it`, async () => {
      const ui = loadUi();
      const html = await ui.renderDocument({ doc: invoice, company, clients: [client], template });
      assert.match(html, /<div class="pinned-footer-document" style="--pinned-footer-space: \d+mm;/);
      const frameStart = html.indexOf('<table class="pinned-page-frame">');
      const spacer = html.indexOf('<tfoot><tr><td><div class="pinned-footer-spacer"></div></td></tr></tfoot>');
      const frameEnd = html.indexOf("</table>", spacer);
      const footer = html.indexOf('class="print-footer-section pinned-footer"');
      const totals = html.indexOf("119,00");
      const qr = html.indexOf('class="invoice-payment-qr"');
      assert.ok(frameStart > 0 && frameStart < totals && totals < spacer, "items and totals are inside the page frame");
      assert.ok(qr > frameStart && qr < spacer, "GiroCode stays in the page content");
      assert.ok(spacer < frameEnd && frameEnd < footer, "footer comes after the frame, not in the content flow");
    });
  }

  it("the footer spacer grows with optional footer rows", async () => {
    const ui = loadUi();
    const plain = await ui.renderDocument({ doc: invoice, company, clients: [client], template: "modern" });
    const full = await ui.renderDocument({ doc: invoice, company: { ...company, phone: "+49 30 1", bank2_iban: "DE02120300000000202051" }, clients: [client], template: "modern" });
    const space = (html) => Number(html.match(/--pinned-footer-space: (\d+)mm;/)[1]);
    assert.ok(space(full) > space(plain));
  });

  it("print CSS pins the footer on every page like DIN 5008 Klassisch", () => {
    const css = fs.readFileSync(path.join(__dirname, "../ui/app.css"), "utf8");
    const print = css.slice(css.indexOf("@media print"));
    assert.match(print, /\.pinned-footer \{\s*position: fixed !important;[\s\S]*?bottom: 0 !important;/);
    assert.match(print, /\.pinned-footer-spacer \{\s*height: var\(--pinned-footer-space, 18mm\) !important;/);
    assert.match(css, /\.pinned-footer \{\s*position: absolute;/);
  });
});
