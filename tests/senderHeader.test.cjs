"use strict";
// A6: sender header without a doubled legal form; reference block with a fixed label column.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { loadUi, textOf } = require("./uiHarness.cjs");

const client = { id: "client-1", name: "Kunde Test AG", city: "Köln" };
const invoice = {
  id: "inv-1",
  invoice_number: "RE-2026-060",
  client_id: "client-1",
  issue_date: "2026-12-11",
  due_date: "2026-12-25",
  status: "draft",
  project_ref: "Neubau Mehrfamilienhaus Beispielstraße 12–14, Bauabschnitt 3, Gewerk Elektro",
  items: [{ description: "Beratung", quantity: 1, price: 100, tax_rate_percent: 19 }],
  subtotal: 100,
  total_vat: 19,
  total_gross: 119,
};

/** Text of the sender header (before the recipient block). */
function headerText(html, template) {
  const marker = { classic: "din5008-header-row", modern: "RECHNUNGSEMPFÄNGER", minimal: "EMPFÄNGER" }[template];
  const start = html.search(/class="(?:din5008-document|pinned-footer-document)"/);
  return textOf(html.slice(start, html.indexOf(marker)));
}

describe("A6: legal form in the letterhead", () => {
  const { ctx } = loadUi();
  it("skips the legal form when the name already ends with it (case and dots ignored)", () => {
    for (const [name, legal_form] of [
      ["Beispiel GmbH", "GmbH"],
      ["Beispiel gmbh", "GmbH"],
      ["Beispiel GmbH", "G.m.b.H."],
      ["Muster e. K.", "e.K."],
      ["Muster e.K.", "e. K."],
      ["Muster UG (haftungsbeschränkt)", "UG (haftungsbeschränkt)"],
      ["Muster GmbH & Co. KG", "GmbH & Co. KG"],
    ]) {
      assert.equal(ctx.headerLegalForm({ name, legal_form }), "", `${name} + ${legal_form}`);
    }
  });
  it("keeps the legal form otherwise", () => {
    for (const [name, legal_form] of [
      ["Muster", "GmbH"],
      ["Musterbek", "e.K."],
      ["Muster GmbH Beratung", "GmbH"],
      ["Muster Design Studio", "Einzelunternehmen"],
    ]) {
      assert.equal(ctx.headerLegalForm({ name, legal_form }), legal_form, `${name} + ${legal_form}`);
    }
    assert.equal(ctx.headerLegalForm({ name: "Muster" }), "");
  });

  for (const template of ["classic", "modern", "minimal"]) {
    it(`${template}: "Beispiel GmbH" + "GmbH" shows GmbH once; "Muster" + "GmbH" still shows it`, async () => {
      const ui = loadUi();
      const dup = headerText(await ui.renderDocument({ doc: invoice, company: { name: "Beispiel GmbH", legal_form: "GmbH", city: "Berlin" }, clients: [client], template }), template);
      assert.equal((dup.match(/GmbH/g) || []).length, 1, dup);
      const plain = headerText(await ui.renderDocument({ doc: invoice, company: { name: "Muster", legal_form: "GmbH", city: "Berlin" }, clients: [client], template }), template);
      assert.equal((plain.match(/GmbH/g) || []).length, 1, plain);
      assert.match(plain, /Muster[\s\S]*GmbH/);
    });
  }

  it("classic footer still names the legal form explicitly", async () => {
    const ui = loadUi();
    const html = await ui.renderDocument({ doc: invoice, company: { name: "Beispiel GmbH", legal_form: "GmbH" }, clients: [client], template: "classic" });
    assert.match(textOf(html), /Rechtsform: GmbH/);
  });
});

describe("A6: header layout", () => {
  it("modern top-aligns logo and company name", async () => {
    const ui = loadUi();
    const html = await ui.renderDocument({ doc: invoice, company: { name: "Beispiel GmbH", logo_base64: "data:image/png;base64,iVBORw0KGgo=" }, clients: [client], template: "modern" });
    const header = html.slice(html.indexOf("Top Modern Header Banner"), html.indexOf("template-company-name"));
    assert.doesNotMatch(header, /align-items: center/);
    assert.match(header, /align-items: flex-start; gap: 16px;/);
  });
  it("classic reference block uses a fixed label column and lets values wrap under themselves", async () => {
    const ui = loadUi();
    const html = await ui.renderDocument({ doc: invoice, company: { name: "Beispiel GmbH" }, clients: [client], template: "classic" });
    const block = html.slice(html.indexOf('class="din5008-info-block"'), html.indexOf("</table>", html.indexOf('class="din5008-info-block"')));
    assert.match(block, /table-layout: fixed;/);
    assert.match(block, /<colgroup><col style="width: 27mm;"><col><\/colgroup>/);
    assert.doesNotMatch(block, /white-space: nowrap/);
    assert.match(block, /Projekt \/ Bauvorhaben:<\/td>\s*<td style="[^"]*vertical-align: top;[^"]*overflow-wrap: anywhere;">Neubau Mehrfamilienhaus/);
  });
});
