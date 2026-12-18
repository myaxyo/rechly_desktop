"use strict";
/*
 * Weekly user feedback, 18 Dec 2026 (demo data only):
 * § 13b UStG reverse charge, "Per E-Mail senden", Geschäftsführer in the footer,
 * Lieferscheinnummer (BT-16), "Ordner öffnen" for the data folder, document
 * text size and the optional return-address line.
 */
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadUi, textOf } = require("./uiHarness.cjs");
const { assertCiiXsd } = require("./ciiXsd.cjs");
const {
  generateXRechnungXML,
  generateZugferdXML,
  generateDatevExport,
  eInvoiceReverseChargeWarning,
} = require("../out/eRechnung");
const { validateInvoice } = require("../out/invoiceValidation");
const { normalizeDocumentOptions } = require("../out/documentStyle");
const { buildMailtoUrl, invoiceMailContent, isMailtoUrl, isPlainEmailAddress } = require("../out/mailto");
const { createRechlyBackupBundle } = require("../out/migration");
const { getDefaultStore } = require("../out/storeDefaults");
const { validateStore } = require("../out/storageValidation");
const tax = require("../ui/taxReports.js");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const company = {
  name: "Musterfirma GmbH",
  legal_form: "GmbH",
  address_line1: "Musterstraße 1",
  postal_code: "12345",
  city: "Musterstadt",
  country: "DE",
  email: "rechnung@musterfirma.example",
  vat_id: "DE123456789",
  tax_number: "12/345/67890",
  bank_name: "Musterbank",
  bank_iban: "DE89370400440532013000",
  bank_bic: "COBADEFFXXX",
};
const client = {
  id: "c1",
  name: "Beispielbau AG",
  contact_person: "Erika Mustermann",
  address_line1: "Beispielweg 2",
  postal_code: "54321",
  city: "Beispielstadt",
  country: "DE",
  vat_id: "DE999999999",
  email: "einkauf@beispielbau.example",
};
const baseInvoice = {
  id: "inv-1",
  invoice_number: "RE-2026-013",
  client_id: "c1",
  issue_date: "2026-12-01",
  due_date: "2026-12-15",
  delivery_date: "2026-11-30",
  status: "draft",
  items: [
    { description: "Trockenbau", quantity: 10, unit_of_measure: "Stunde", price: 55, tax_rate_percent: 19 },
    { description: "Material", quantity: 1, unit_of_measure: "Pauschal", price: 250, tax_rate_percent: 7 },
  ],
};
const TEMPLATES = ["classic", "modern", "minimal"];

function stored(extra = {}, options = {}) {
  return validateInvoice({ ...baseInvoice, ...extra }, [], ["c1"], options);
}
async function render(doc, comp = company, template = "classic", kind = "invoice") {
  const ui = loadUi();
  return ui.renderDocument({ kind, doc, company: comp, clients: [client], template });
}
function documentPart(html) {
  const at = html.search(/<div class="(din5008-document|pinned-footer-document)/);
  assert.ok(at >= 0, "document root present");
  return html.slice(at);
}
function footerOf(html) {
  const at = html.lastIndexOf('class="print-footer-section');
  assert.ok(at > 0, "footer present");
  return html.slice(at);
}

describe("§ 13b UStG reverse charge", () => {
  it("validateInvoice bills every line at 0 %, net prices, VAT 0 and gross = net", () => {
    const inv = stored({ reverse_charge: true, price_mode: "gross" });
    assert.equal(inv.reverse_charge, true);
    assert.equal(inv.price_mode, undefined);
    assert.deepEqual(inv.items.map((i) => i.tax_rate_percent), [0, 0]);
    assert.equal(inv.subtotal, 800);
    assert.equal(inv.total_vat, 0);
    assert.equal(inv.total_gross, 800);
  });

  it("false or missing leaves the invoice as before and stores no flag", () => {
    const plain = stored();
    const off = stored({ reverse_charge: false });
    assert.equal("reverse_charge" in off, false);
    assert.deepEqual(off, plain);
    assert.equal(plain.total_vat, 122);
  });

  it("cannot be combined with the Kleinunternehmerregelung (§ 19 UStG)", () => {
    assert.throws(() => stored({ reverse_charge: true }, { isSmallBusiness: true }), /§ 19 UStG/);
    assert.throws(() => stored({ reverse_charge: "yes" }), /§ 13b/);
  });

  it("XML: category AE at 0 % on lines and breakdown, with VATEX-EU-AE and the § 13b reason, schema-valid", () => {
    const inv = stored({
      reverse_charge: true,
      items: [...baseInvoice.items, { description: "Nachlass", quantity: 1, price: -50, tax_rate_percent: 19, is_discount: true }],
    });
    for (const xml of [generateXRechnungXML(inv, company, client), generateZugferdXML(inv, company, client)]) {
      assert.equal((xml.match(/<ram:CategoryCode>AE<\/ram:CategoryCode>/g) || []).length, 4, "2 lines + allowance + breakdown");
      assert.doesNotMatch(xml, /<ram:CategoryCode>(S|Z|E)<\/ram:CategoryCode>/);
      assert.match(xml, /<ram:ExemptionReason>Steuerschuldnerschaft des Leistungsempfängers \(§ 13b UStG\)<\/ram:ExemptionReason>/);
      assert.match(xml, /<ram:CategoryCode>AE<\/ram:CategoryCode>\s*<ram:ExemptionReasonCode>VATEX-EU-AE<\/ram:ExemptionReasonCode>\s*<ram:RateApplicablePercent>0<\/ram:RateApplicablePercent>/);
      assert.match(xml, /<ram:TaxTotalAmount currencyID="EUR">0\.00<\/ram:TaxTotalAmount>/);
      assert.match(xml, /<ram:GrandTotalAmount>750\.00<\/ram:GrandTotalAmount>/);
      assertCiiXsd(xml);
    }
  });

  it("ignores the flag for a Kleinunternehmer (category E stays) and leaves standard invoices unchanged", () => {
    const small = { ...company, is_small_business: true };
    const xml = generateXRechnungXML({ ...stored(), reverse_charge: true }, small, client);
    assert.match(xml, /<ram:CategoryCode>E<\/ram:CategoryCode>/);
    assert.doesNotMatch(xml, /AE<\/ram:CategoryCode>|VATEX/);
    const std = generateXRechnungXML(stored(), company, client);
    assert.match(std, /<ram:CategoryCode>S<\/ram:CategoryCode>/);
    assert.doesNotMatch(std, /VATEX|ExemptionReason/);
  });

  it("e-invoice export needs the client's USt-IdNr. (BR-AE-2), the PDF does not", () => {
    const inv = stored({ reverse_charge: true });
    assert.equal(eInvoiceReverseChargeWarning(inv, company, client), null);
    assert.match(eInvoiceReverseChargeWarning(inv, company, { ...client, vat_id: " " }), /BR-AE-2/);
    assert.equal(eInvoiceReverseChargeWarning(stored(), company, { ...client, vat_id: "" }), null);
    const main = read("src/main.ts");
    assert.equal((main.match(/eInvoiceReverseChargeWarning\(inv, company, client\)/g) || []).length, 2, "XRechnung and ZUGFeRD exports check it");
  });

  it("DATEV books § 13b revenue on SKR03 8337, other invoices stay on 8400 / 8195", () => {
    const rc = { ...stored({ reverse_charge: true }), status: "sent" };
    const std = { ...stored({ id: "inv-2", invoice_number: "RE-2026-014" }), status: "sent" };
    const rows = generateDatevExport([rc, std], company).split("\r\n").slice(2);
    assert.match(rows[0], /^800,00;"S";"EUR";10000;8337;/);
    assert.match(rows[1], /^922,00;"S";"EUR";10000;8400;/);
    const small = generateDatevExport([rc], { ...company, is_small_business: true }).split("\r\n")[2];
    assert.match(small, /;10000;8195;/);
  });

  for (const template of TEMPLATES) {
    it(`${template}: prints the § 13b notice (DE and EN) instead of VAT rows`, async () => {
      const inv = stored({ reverse_charge: true });
      const de = textOf(documentPart(await render(inv, company, template)));
      assert.match(de, /Steuerschuldnerschaft des Leistungsempfängers gemäß § 13b UStG\./);
      assert.doesNotMatch(de, /Umsatzsteuer 0/);
      const ui = loadUi();
      ui.run("RechlyI18n.setLanguages({ ui: 'de', document: 'en' })");
      const en = textOf(documentPart(await ui.renderDocument({ kind: "invoice", doc: inv, company, clients: [client], template })));
      assert.match(en, /Reverse charge – VAT payable by the recipient \(§ 13b UStG\)\./);
      const offer = await render({ ...inv, offer_number: "AN-1", valid_until: "2026-12-31" }, company, template, "offer");
      assert.doesNotMatch(textOf(offer), /13b/, "offers never carry the notice");
    });
  }

  it("compliance checklist warns when the client has no USt-IdNr.", () => {
    globalThis.T = (text, params = []) => String(text).replace(/\{(\d+)\}/g, (_, i) => params[i]);
    require("../ui/compliance.js");
    const report = (input) => globalThis.RechlyCompliance.buildComplianceReport({ invoiceNumber: "1", issueDate: "2026-12-01", sellerName: "A", buyerName: "B", lineCount: 1, ...input });
    const check = (r) => r.checks.find((c) => c.id === "reverse-charge-buyer-vat");
    assert.equal(check(report({})), undefined);
    assert.equal(check(report({ reverseCharge: true })).severity, "warn");
    assert.equal(check(report({ reverseCharge: true, buyerVatId: "DE999999999" })).severity, "pass");
  });

  it("UStVA puts § 13b revenue into Kz. 60, not into 81/86 or tax-free", () => {
    const inv = { ...stored({ reverse_charge: true }), status: "sent" };
    const report = tax.computeUstva(tax.revenueLines([inv], company, "soll"), [], tax.periodFor(2026, "Q4"));
    assert.equal(report.kz60Net, 800);
    assert.equal(report.kz81Net, 0);
    assert.equal(report.taxFreeNet, 0);
    assert.equal(report.kz83Zahllast, 0);
  });

  it("is kept in storage, backups and copies; a non-boolean is rejected", () => {
    const data = getDefaultStore();
    data.clients = [client];
    data.invoices = [{ ...stored({ reverse_charge: true }) }];
    assert.equal(validateStore(data).invoices[0].reverse_charge, true);
    assert.throws(() => validateStore({ ...data, invoices: [{ ...data.invoices[0], reverse_charge: 1 }] }), /§ 13b/);
    const bundle = createRechlyBackupBundle({ ...data, clients: [client] });
    assert.equal(bundle.invoices[0].reverse_charge, true);
    const app = read("ui/app.js");
    assert.match(app, /source\.reverse_charge === true \? \{ reverse_charge: true \}/, "credit notes and copies keep § 13b");
  });
});

describe("Per E-Mail senden (mailto)", () => {
  it("builds an encoded mailto: link with recipient, subject and CRLF line breaks", () => {
    const url = buildMailtoUrl({ to: "einkauf@beispielbau.example", subject: "Rechnung RE-1 – Müller & Söhne", body: "Zeile 1\nZeile 2 & mehr?=#" });
    assert.ok(url.startsWith("mailto:einkauf@beispielbau.example?subject="));
    const parsed = new URL(url);
    assert.equal(parsed.protocol, "mailto:");
    assert.equal(parsed.searchParams.get("subject"), "Rechnung RE-1 – Müller & Söhne");
    assert.equal(parsed.searchParams.get("body"), "Zeile 1\r\nZeile 2 & mehr?=#");
    assert.doesNotMatch(url, /[\s\n]/);
  });

  it("opens with an empty recipient when the client has no (valid) address", () => {
    for (const to of [undefined, "", "keine-adresse", "a@b.example?cc=x@y.example", "a@b.example\r\nBcc: x@y.example", "Name <a@b.example>"]) {
      assert.ok(buildMailtoUrl({ to, subject: "S", body: "B" }).startsWith("mailto:?subject=S&body=B"), String(to));
    }
    assert.equal(isPlainEmailAddress("einkauf@beispielbau.example"), true);
  });

  it("caps long subjects and texts and keeps the subject on one line", () => {
    const url = buildMailtoUrl({ to: "", subject: `${"x".repeat(500)}\nBcc: y`, body: "y".repeat(5000) });
    const parsed = new URL(url);
    assert.ok(parsed.searchParams.get("subject").length <= 200);
    assert.doesNotMatch(parsed.searchParams.get("subject"), /\n/);
    assert.ok(parsed.searchParams.get("body").length <= 1500);
  });

  it("only mailto: URLs pass the scheme check", () => {
    assert.equal(isMailtoUrl("mailto:a@b.example?subject=x"), true);
    for (const bad of ["https://rechly.de", "javascript:alert(1)", "file:///etc/passwd", "MAILTO:x", " mailto:a@b.example", 42, null]) {
      assert.equal(isMailtoUrl(bad), false, String(bad));
    }
    const main = read("src/main.ts");
    const handler = main.slice(main.indexOf('ipcMain.handle("export:email"'), main.indexOf('ipcMain.handle("export:zugferd"'));
    assert.match(handler, /if \(isMailtoUrl\(url\)\)/);
    assert.match(handler, /shell\.showItemInFolder\(filePath\)/);
    assert.doesNotMatch(handler, /openExternal\((?!url\))/, "only the built link is opened");
  });

  it("text: open invoice with amount and due date, paid invoice, credit note", () => {
    const open = invoiceMailContent({ invoice_number: "RE-2026-013", total_gross: 952, status: "sent", due_date: "2026-12-15" }, company, client, 952);
    assert.equal(open.subject, "Rechnung RE-2026-013 – Musterfirma GmbH");
    assert.match(open.body, /^Guten Tag Erika Mustermann,/);
    assert.match(open.body, /unsere Rechnung RE-2026-013 über 952,00\s€\./);
    assert.match(open.body, /Bitte überweisen Sie 952,00\s€ bis zum 15\.12\.2026\./);
    assert.match(open.body, /Mit freundlichen Grüßen\nMusterfirma GmbH$/);
    const paid = invoiceMailContent({ invoice_number: "RE-1", total_gross: 10, status: "paid", due_date: "2026-12-15" }, company, null, 0);
    assert.match(paid.body, /^Sehr geehrte Damen und Herren,/);
    assert.match(paid.body, /bereits bezahlt/);
    assert.doesNotMatch(paid.body, /überweisen/);
    const credit = invoiceMailContent({ invoice_number: "GS-1", total_gross: 10, document_type: "credit_note", due_date: "2026-12-15" }, company, null, 10);
    assert.equal(credit.subject, "Gutschrift GS-1 – Musterfirma GmbH");
    assert.doesNotMatch(credit.body, /überweisen/);
  });

  it("is offered in the invoice menu and in the preview toolbar", async () => {
    const html = await render(stored(), company);
    assert.match(html, /onclick="sendInvoiceByEmail\('inv-1'\)"/);
    const offer = await render({ ...stored(), offer_number: "AN-1", valid_until: "2026-12-31" }, company, "classic", "offer");
    assert.doesNotMatch(offer, /sendInvoiceByEmail/);
  });
});

describe("Geschäftsführer in the footer (§ 35a GmbHG)", () => {
  const withDirectors = { ...company, managing_directors: "Max Mustermann & <Erika> Muster" };

  it("classic: printed under Rechtsform, escaped, and the footer space grows by one line", async () => {
    const footer = footerOf(await render(stored(), withDirectors));
    assert.match(footer, /Rechtsform: GmbH<br>Geschäftsführer: Max Mustermann &amp; &lt;Erika&gt; Muster/);
    const ui = loadUi();
    const plainLines = ui.run("classicFooterLines(__input)", company);
    const withLines = ui.run("classicFooterLines(__input)", withDirectors);
    assert.equal(withLines, plainLines + 1);
  });

  for (const template of ["modern", "minimal"]) {
    it(`${template}: printed in the footer and counted in the pinned footer space`, async () => {
      const footer = footerOf(await render(stored(), withDirectors, template));
      assert.match(footer, /class="footer-directors"[^>]*>Geschäftsführer: Max Mustermann &amp; &lt;Erika&gt; Muster/);
      const ui = loadUi();
      const plain = ui.run("pinnedFooterSpaceMm(__input)", company);
      const grown = ui.run("pinnedFooterSpaceMm(__input)", withDirectors);
      assert.ok(grown - plain >= 4 && grown - plain <= 5, `one 4.5 mm row more (${plain} -> ${grown})`);
    });
  }

  it("empty or absent leaves every footer exactly as before", async () => {
    for (const template of TEMPLATES) {
      const before = documentPart(await render(stored(), company, template));
      const empty = documentPart(await render(stored(), { ...company, managing_directors: "  " }, template));
      assert.equal(empty, before, template);
    }
  });

  it("settings: saved trimmed, empty removed, kept in backups and accepted by storage validation", () => {
    assert.equal(normalizeDocumentOptions({ ...company, managing_directors: "  Max\n Mustermann " }).managing_directors, "Max Mustermann");
    assert.equal("managing_directors" in normalizeDocumentOptions({ ...company, managing_directors: "  " }), false);
    const data = getDefaultStore();
    data.company = withDirectors;
    assert.equal(validateStore(data).company.managing_directors, withDirectors.managing_directors);
    assert.equal(createRechlyBackupBundle(data).company.managing_directors, withDirectors.managing_directors, "same field name as Rechly Web");
    const ui = loadUi();
    ui.element("set-directors").value = "  Erika Muster ";
    assert.equal(ui.run("collectSettingsCompany()").managing_directors, "Erika Muster");
  });
});

describe("Lieferscheinnummer (BT-16)", () => {
  it("is stored trimmed, and blank is removed", () => {
    assert.equal(stored({ delivery_note_ref: "  LS-2026-0815 " }).delivery_note_ref, "LS-2026-0815");
    assert.equal("delivery_note_ref" in stored({ delivery_note_ref: "   " }), false);
    assert.throws(() => stored({ delivery_note_ref: "LS\u0007" }), /Lieferscheinnummer/);
  });

  for (const template of TEMPLATES) {
    it(`${template}: printed in the reference block, escaped`, async () => {
      const html = documentPart(await render(stored({ delivery_note_ref: "LS-<1>&2" }), company, template));
      assert.match(html, /Lieferschein-Nr\./);
      assert.match(html, /LS-&lt;1&gt;&amp;2/);
      const none = documentPart(await render(stored(), company, template));
      assert.doesNotMatch(none, /Lieferschein/);
    });
  }

  it("XML: DespatchAdviceReferencedDocument right after the delivery event, schema-valid; none when blank", () => {
    for (const gen of [generateXRechnungXML, generateZugferdXML]) {
      const xml = gen(stored({ delivery_note_ref: "LS-<1>&2" }), company, client);
      assert.match(xml, /<\/ram:ActualDeliverySupplyChainEvent>\s*<ram:DespatchAdviceReferencedDocument><ram:IssuerAssignedID>LS-&lt;1&gt;&amp;2<\/ram:IssuerAssignedID><\/ram:DespatchAdviceReferencedDocument>\s*<\/ram:ApplicableHeaderTradeDelivery>/);
      assertCiiXsd(xml);
      assert.doesNotMatch(gen(stored(), company, client), /DespatchAdvice/);
    }
    const withShipTo = generateXRechnungXML(stored({
      delivery_note_ref: "LS-1",
      e_invoice: { delivery: { name: "Lager", street: "Werkstraße 5", postal_code: "20095", city: "Hamburg", country: "DE" } },
    }), company, client);
    assertCiiXsd(withShipTo);
  });

  it("is kept in storage and backups", () => {
    const data = getDefaultStore();
    data.clients = [client];
    data.invoices = [stored({ delivery_note_ref: "LS-1" })];
    assert.equal(validateStore(data).invoices[0].delivery_note_ref, "LS-1");
    assert.throws(() => validateStore({ ...data, invoices: [{ ...data.invoices[0], delivery_note_ref: "x".repeat(201) }] }), /delivery_note_ref/);
    assert.equal(createRechlyBackupBundle({ ...data, clients: [client] }).invoices[0].delivery_note_ref, "LS-1");
  });
});

describe("Document text size and return-address line (Rechnungsdesign)", () => {
  it("defaults print byte-identical documents", async () => {
    for (const template of TEMPLATES) {
      const before = documentPart(await render(stored(), company, template));
      const normal = documentPart(await render(stored(), { ...company, pdf_font_size: "normal", show_return_address_line: true }, template));
      assert.equal(normal, before, template);
      assert.doesNotMatch(before, /data-doc-text/);
    }
  });

  for (const size of ["compact", "large"]) {
    it(`${size}: every template is marked for the print CSS, the content stays the same`, async () => {
      for (const template of TEMPLATES) {
        const html = documentPart(await render(stored(), { ...company, pdf_font_size: size }, template));
        assert.match(html.slice(0, 600), new RegExp(`data-doc-text="${size}"`), template);
        assert.equal(textOf(html), textOf(documentPart(await render(stored(), company, template))), template);
      }
    });
  }

  it("CSS scales the sender name and body, never the address window or the pinned footer", () => {
    const css = read("ui/app.css");
    for (const size of ["compact", "large"]) {
      assert.match(css, new RegExp(`\\.din5008-document\\[data-doc-text="${size}"\\] \\.template-company-name \\{ zoom:`));
      assert.match(css, new RegExp(`\\.din5008-document\\[data-doc-text="${size}"\\] \\.din5008-page-frame > tbody > tr > td > :not\\(\\.din5008-letterhead\\):not\\(\\.din5008-header-row\\) \\{ zoom:`));
      assert.match(css, new RegExp(`\\.pinned-footer-document\\[data-doc-text="${size}"\\] \\.pinned-page-frame > tbody > tr > td > \\* \\{ zoom:`));
    }
    assert.doesNotMatch(css, /data-doc-text[^{]*(print-footer-section|din5008-footer|pinned-footer)\b[^-]/);
  });

  it("return-address line off: the repeated company line is gone, its space stays", async () => {
    const html = documentPart(await render(stored(), { ...company, show_return_address_line: false }));
    assert.doesNotMatch(html, /class="din5008-return-address[" ]/);
    assert.match(html, /<div class="din5008-return-address-spacer"><\/div>/);
    assert.doesNotMatch(textOf(html), /Musterfirma GmbH • Musterstraße 1/);
  });

  it("settings are validated, defaults are not stored, and backups keep them", () => {
    assert.equal("pdf_font_size" in normalizeDocumentOptions({ ...company, pdf_font_size: "normal" }), false);
    assert.equal(normalizeDocumentOptions({ ...company, pdf_font_size: "compact" }).pdf_font_size, "compact");
    assert.throws(() => normalizeDocumentOptions({ ...company, pdf_font_size: "huge" }), /Schriftgröße/);
    assert.equal("show_return_address_line" in normalizeDocumentOptions({ ...company, show_return_address_line: true }), false);
    assert.equal(normalizeDocumentOptions({ ...company, show_return_address_line: false }).show_return_address_line, false);
    const data = getDefaultStore();
    data.company = { ...company, pdf_font_size: "large", show_return_address_line: false };
    const valid = validateStore(data).company;
    assert.equal(valid.pdf_font_size, "large");
    assert.equal(valid.show_return_address_line, false);
    assert.throws(() => validateStore({ ...data, company: { ...company, pdf_font_size: 3 } }));
    assert.throws(() => validateStore({ ...data, company: { ...company, show_return_address_line: "no" } }), /Absenderzeile/);
    const bundle = createRechlyBackupBundle(data).company;
    assert.equal(bundle.pdf_font_size, "large");
    assert.equal(bundle.show_return_address_line, false);
  });

  it("the settings form reads both options (and drops the defaults)", () => {
    const ui = loadUi();
    ui.run("currentStore = __input", { company: { ...company } });
    ui.element("set-pdf-font-size").value = "compact";
    ui.element("set-return-address").checked = false;
    const comp = ui.run("collectSettingsCompany()");
    assert.equal(comp.pdf_font_size, "compact");
    assert.equal(comp.show_return_address_line, false);
    ui.element("set-pdf-font-size").value = "normal";
    ui.element("set-return-address").checked = true;
    const defaults = ui.run("collectSettingsCompany()");
    assert.equal("pdf_font_size" in defaults, false);
    assert.equal("show_return_address_line" in defaults, false);
  });
});

describe("Ordner öffnen (local database folder)", () => {
  it("the main process opens only the active company's data folder", () => {
    const main = read("src/main.ts");
    const handler = main.slice(main.indexOf('ipcMain.handle("storage:openDataFolder"'));
    assert.match(handler.slice(0, 400), /async \(\) =>/, "takes no path from the renderer");
    assert.match(handler.slice(0, 400), /path\.dirname\(store\.getVaultPath\(\)\)/);
    assert.match(handler.slice(0, 400), /shell\.openPath\(folder\)/);
    assert.match(read("src/preload.ts"), /openDataFolder: \(\): Promise<boolean> => ipcRenderer\.invoke\("storage:openDataFolder"\)/);
  });

  it("the storage card shows the button and the hidden-AppData hint only for AppData paths", () => {
    const js = read("ui/storage.js");
    assert.match(js, /data-open-data-folder/);
    assert.match(js, /\/appdata\/i\.test/);
    assert.match(js, /Unter Windows ist der Ordner AppData standardmäßig ausgeblendet/);
  });
});
