"use strict";
// Small "Erstellt mit Rechly · rechly.de" line on printed documents: on by default,
// in every template and document kind, in the document language, never in the
// e-invoice XML, and switchable off. The page-break guarantee (footer grows 4 mm,
// bottom page margin shrinks 4 mm) is checked against the CSS below.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadUi, textOf } = require("./uiHarness.cjs");

const company = {
  name: "Musterfirma GmbH",
  address_line1: "Musterstraße 1",
  postal_code: "12345",
  city: "Musterstadt",
  bank_iban: "DE89370400440532013000",
  vat_id: "DE123456789",
};
const client = { id: "client-1", name: "Beispielkunde AG", city: "Beispielstadt" };
const invoice = {
  id: "inv-1",
  invoice_number: "RE-2026-0042",
  client_id: "client-1",
  issue_date: "2026-12-17",
  due_date: "2026-12-31",
  status: "sent",
  items: [{ description: "Beratung", quantity: 1, price: 100, tax_rate_percent: 19 }],
  subtotal: 100,
  total_vat: 19,
  total_gross: 119,
};
const creditNote = { ...invoice, id: "inv-2", invoice_number: "GS-2026-0001", document_type: "credit_note" };
const offer = { ...invoice, id: "off-1", offer_number: "AN-2026-0007", valid_until: "2027-01-17", status: "draft" };
const TEMPLATES = ["classic", "modern", "minimal"];
const DE = "Erstellt mit Rechly · rechly.de";
const EN = "Created with Rechly · rechly.de";

async function render({ kind = "invoice", doc = invoice, comp = company, template = "classic", language = "de" } = {}) {
  const ui = loadUi();
  ui.run(`RechlyI18n.setLanguages({ ui: 'de', document: '${language}' })`);
  return ui.renderDocument({ kind, doc, company: comp, clients: [client], template });
}

const footerSpace = (html) => Number((html.match(/--(?:din5008|pinned)-footer-space: (\d+)mm;/) || [])[1]);

describe("Rechly credit line", () => {
  for (const template of TEMPLATES) {
    it(`${template}: on by default for invoices, credit notes and offers, inside the pinned footer`, async () => {
      for (const [kind, doc] of [["invoice", invoice], ["invoice", creditNote], ["offer", offer]]) {
        const html = await render({ kind, doc, template });
        assert.equal(textOf(html).split(DE).length - 1, 1, `${template}/${doc.id}: exactly one credit line`);
        const footer = html.indexOf('class="print-footer-section');
        assert.ok(footer > 0 && html.indexOf('class="rechly-credit"') > footer, "credit is part of the footer");
        assert.match(html, /<div class="(?:din5008|pinned-footer)-document" [^>]*data-rechly-credit>/);
      }
    });

    it(`${template}: English documents say "Created with Rechly"`, async () => {
      const text = textOf(await render({ template, language: "en" }));
      assert.ok(text.includes(EN));
      assert.ok(!text.includes("Erstellt mit"));
    });

    it(`${template}: switched off, the document is exactly as without the feature`, async () => {
      const off = await render({ template, comp: { ...company, show_rechly_credit: false } });
      const on = await render({ template });
      assert.ok(!off.includes("rechly-credit") && !off.includes("data-rechly-credit"));
      assert.ok(!textOf(off).includes("Rechly"));
      // The credit reserves exactly 4 mm extra footer space, nothing else changes in the layout.
      assert.equal(footerSpace(on) - footerSpace(off), 4);
    });
  }

  it("print CSS: the bottom page margin shrinks by the same 4 mm the footer grows", () => {
    const css = fs.readFileSync(path.join(__dirname, "../ui/app.css"), "utf8");
    const margin = (name) => {
      const block = css.match(new RegExp(`@page${name ? ` ${name}` : ""} \\{[^}]*margin: ([\\d.]+)mm ([\\d.]+)mm ([\\d.]+)mm ([\\d.]+)mm;`));
      assert.ok(block, `@page ${name || "(default)"} has four margins`);
      return block.slice(1).map(Number);
    };
    const shrink = (base, credit) => {
      assert.deepEqual([credit[0], credit[1], credit[3]], [base[0], base[1], base[3]], "only the bottom margin differs");
      assert.equal(base[2] - credit[2], 4);
    };
    shrink(margin(""), margin("pinned-credit"));
    shrink(margin("din5008"), margin("din5008-credit"));
    const print = css.slice(css.indexOf("@media print"));
    assert.match(print, /\.din5008-document\[data-rechly-credit\] \{\s*page: din5008-credit;/);
    assert.match(print, /\.pinned-footer-document\[data-rechly-credit\] \{\s*page: pinned-credit;/);
    // One 6 pt line at line-height 1.2 (2.54 mm) plus a 1.4 mm gap fits into the 4 mm.
    assert.match(css, /\.rechly-credit \{[^}]*margin-top: 1\.4mm;[^}]*font-size: 6pt;[^}]*line-height: 1\.2;/);
    assert.match(css, /\.din5008-document\[data-rechly-credit\] \.din5008-footer \{[^}]*row-gap: 1\.4mm;/);
  });

  it("the settings screen saves the switch", () => {
    const source = fs.readFileSync(path.join(__dirname, "../ui/app.js"), "utf8");
    assert.match(source, /id="set-rechly-credit" \$\{comp\.show_rechly_credit === false \? '' : 'checked'\}/);
    assert.match(source, /show_rechly_credit: document\.getElementById\('set-rechly-credit'\)\?\.checked/);
  });

  it("is stored as a company setting and survives a Rechly backup (web <-> desktop)", () => {
    const { getDefaultStore } = require("../out/storeDefaults");
    const { validateStore } = require("../out/storageValidation");
    const { createRechlyBackupBundle } = require("../out/migration");
    const defaults = getDefaultStore();
    assert.equal(defaults.company?.show_rechly_credit, undefined, "new and existing stores: not set = shown");
    const off = { ...defaults, company: { ...defaults.company, show_rechly_credit: false } };
    assert.equal(validateStore(off).company.show_rechly_credit, false);
    assert.throws(() => validateStore({ ...defaults, company: { ...defaults.company, show_rechly_credit: "nein" } }));
    assert.equal(createRechlyBackupBundle(off).company.show_rechly_credit, false);
    assert.equal(createRechlyBackupBundle(defaults).company.show_rechly_credit, undefined);
  });

  it("never reaches the e-invoice XML (XRechnung and ZUGFeRD)", () => {
    const { generateXRechnungXML, generateZugferdXML } = require("../out/eRechnung");
    const seller = { ...company, country: "DE", email: "info@musterfirma.example" };
    const buyer = { id: "client-1", name: "Beispielkunde AG", address_line1: "Beispielweg 2", postal_code: "54321", city: "Beispielstadt", country: "DE" };
    for (const generate of [generateXRechnungXML, generateZugferdXML]) {
      const on = generate(invoice, seller, buyer);
      const off = generate(invoice, { ...seller, show_rechly_credit: false }, buyer);
      assert.equal(on, off, "XML is byte-identical with the switch on or off");
      assert.doesNotMatch(on, /Erstellt mit|Created with|rechly\.de/);
    }
  });
});
