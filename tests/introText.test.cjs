const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
    DEFAULT_INTRO_TEXTS,
    MAX_INTRO_TEXT_LENGTH,
    normalizeIntroText,
    resolveIntroText,
    formatIntroTextHtml,
} = require("../out/introText");
const { validateInvoice } = require("../out/invoiceValidation");
const { validateStore } = require("../out/storageValidation");
const { getDefaultStore } = require("../out/storeDefaults");
const { createRechlyBackupBundle, executeMigrationImport } = require("../out/migration");

const baseInvoice = () => ({
    id: "inv-intro-1",
    invoice_number: "RE-2026-901",
    client_id: "client-1",
    issue_date: "2026-12-04",
    due_date: "2026-12-18",
    status: "sent",
    items: [{ description: "Beratung", quantity: 1, price: 100, tax_rate_percent: 19 }],
});

test("normalizeIntroText trims, normalizes newlines, preserves empty string, and enforces max length", () => {
    assert.equal(normalizeIntroText(undefined), undefined);
    assert.equal(normalizeIntroText(null), undefined);
    assert.equal(normalizeIntroText(""), "");
    assert.equal(normalizeIntroText("   \r\n  "), "");
    assert.equal(normalizeIntroText("  Hallo\r\nWelt  "), "Hallo\nWelt");
    assert.equal(normalizeIntroText("a".repeat(MAX_INTRO_TEXT_LENGTH)).length, MAX_INTRO_TEXT_LENGTH);
    assert.throws(() => normalizeIntroText("a".repeat(MAX_INTRO_TEXT_LENGTH + 1)), /maximal 1000 Zeichen/);
    assert.throws(() => normalizeIntroText(123), /Text/);
});

test("resolveIntroText honors per-document override, company default, and legacy fallback", () => {
    // Legacy data without any intro settings -> byte-identical default wording
    assert.equal(
        resolveIntroText("invoice", undefined, {}),
        "Sehr geehrte Damen und Herren, wir bedanken uns für Ihren Auftrag und stellen folgende Positionen in Rechnung:",
    );
    assert.equal(
        resolveIntroText("offer", undefined, {}),
        "Sehr geehrte Damen und Herren, vielen Dank für Ihre Anfrage. Gerne bieten wir Ihnen folgende Leistungen an:",
    );

    // Company Ich-Variante and empty default
    assert.equal(
        resolveIntroText("invoice", undefined, { intro_text_invoice: DEFAULT_INTRO_TEXTS.invoice.ich }),
        DEFAULT_INTRO_TEXTS.invoice.ich,
    );
    assert.equal(
        resolveIntroText("invoice", undefined, { intro_text_invoice: "" }),
        "",
    );
    assert.equal(
        resolveIntroText("offer", null, { intro_text_offer: "" }),
        "",
    );

    // Per-document override wins over company default (both empty and custom)
    assert.equal(
        resolveIntroText("invoice", "", { intro_text_invoice: DEFAULT_INTRO_TEXTS.invoice.wir }),
        "",
    );
    assert.equal(
        resolveIntroText("invoice", "Sehr geehrter Herr Müller,", { intro_text_invoice: "" }),
        "Sehr geehrter Herr Müller,",
    );
});

test("formatIntroTextHtml escapes HTML entities and converts newlines to <br>", () => {
    assert.equal(formatIntroTextHtml(""), "");
    assert.equal(
        formatIntroTextHtml('Hallo <b>Welt</b> & "Freunde"\nZeile 2 <script>x</script>'),
        "Hallo &lt;b&gt;Welt&lt;/b&gt; &amp; &quot;Freunde&quot;<br>Zeile 2 &lt;script&gt;x&lt;/script&gt;",
    );
});

test("validateInvoice validates and preserves intro_text (including empty string)", () => {
    const emptyIntro = validateInvoice({ ...baseInvoice(), intro_text: "" }, [], ["client-1"]);
    assert.equal(emptyIntro.intro_text, "");

    const customIntro = validateInvoice({ ...baseInvoice(), intro_text: "  Hallo\r\nKunde  " }, [], ["client-1"]);
    assert.equal(customIntro.intro_text, "Hallo\nKunde");

    const omittedIntro = validateInvoice(baseInvoice(), [], ["client-1"]);
    assert.equal("intro_text" in omittedIntro, false);

    assert.throws(
        () => validateInvoice({ ...baseInvoice(), intro_text: "x".repeat(1001) }, [], ["client-1"]),
        /maximal 1000 Zeichen/,
    );
});

test("validateStore validates company, invoice, offer, and template intro text limits", () => {
    const store = getDefaultStore();
    store.company.intro_text_invoice = "";
    store.company.intro_text_offer = "Individueller Angebotstext";
    store.invoices[0].intro_text = "";
    store.offers.push({
        id: "off-1",
        offer_number: "AN-2026-001",
        client_id: store.clients[0].id,
        issue_date: "2026-12-04",
        valid_until: "2027-01-03",
        status: "draft",
        items: [{ description: "Leistung", quantity: 1, price: 50, tax_rate_percent: 19 }],
        intro_text: "Hallo\nAngebot",
    });
    store.invoiceTemplates = [{
        id: "tpl-1",
        name: "Standard",
        client_id: store.clients[0].id,
        items: [{ description: "Leistung", quantity: 1, price: 50, tax_rate_percent: 19 }],
        intro_text: "",
    }];

    const validated = validateStore(store);
    assert.equal(validated.company.intro_text_invoice, "");
    assert.equal(validated.invoices[0].intro_text, "");
    assert.equal(validated.offers[0].intro_text, "Hallo\nAngebot");
    assert.equal(validated.invoiceTemplates[0].intro_text, "");

    assert.throws(() => {
        const bad = structuredClone(store);
        bad.company.intro_text_invoice = "x".repeat(1001);
        validateStore(bad);
    }, /maximal 1000 Zeichen/);

    assert.throws(() => {
        const bad = structuredClone(store);
        bad.invoices[0].intro_text = "x".repeat(1001);
        validateStore(bad);
    }, /maximal 1000 Zeichen/);
});

test("backup bundle round-trips intro_text on company, invoices, and offers and remains compatible with legacy backups", () => {
    const source = getDefaultStore();
    source.company.name = "Musterbau Hauschild";
    source.company.vat_id = "DE999888777";
    source.company.intro_text_invoice = "";
    source.company.intro_text_offer = DEFAULT_INTRO_TEXTS.offer.ich;
    source.invoices[0].intro_text = "Sehr geehrter Herr Müller,\nwie besprochen:";
    source.offers.push({
        id: "off-backup-1",
        offer_number: "AN-2026-009",
        client_id: source.clients[0].id,
        issue_date: "2026-12-04",
        valid_until: "2027-01-04",
        status: "draft",
        items: [{ description: "Musterbau", quantity: 1, price: 200, tax_rate_percent: 19 }],
        subtotal: 200,
        total_vat: 38,
        total_gross: 238,
        intro_text: "",
    });

    const bundle = createRechlyBackupBundle(source);
    assert.equal(bundle.company.intro_text_invoice, "");
    assert.equal(bundle.company.intro_text_offer, DEFAULT_INTRO_TEXTS.offer.ich);
    assert.equal(bundle.invoices[0].intro_text, "Sehr geehrter Herr Müller,\nwie besprochen:");
    assert.equal(bundle.offers[0].intro_text, "");

    const freshTarget = getDefaultStore();
    freshTarget.invoices = [];
    freshTarget.offers = [];
    const { updatedStore } = executeMigrationImport(freshTarget, bundle);
    validateStore(updatedStore);
    assert.equal(updatedStore.company.intro_text_invoice, "");
    assert.equal(updatedStore.company.intro_text_offer, DEFAULT_INTRO_TEXTS.offer.ich);
    assert.equal(updatedStore.invoices[0].intro_text, "Sehr geehrter Herr Müller,\nwie besprochen:");
    assert.equal(updatedStore.offers[0].intro_text, "");

    // Legacy backup without intro_text fields imports cleanly
    const legacyBundle = structuredClone(bundle);
    delete legacyBundle.company.intro_text_invoice;
    delete legacyBundle.company.intro_text_offer;
    delete legacyBundle.invoices[0].intro_text;
    delete legacyBundle.offers[0].intro_text;

    const legacyTarget = getDefaultStore();
    legacyTarget.invoices = [];
    legacyTarget.offers = [];
    const { updatedStore: legacyStore } = executeMigrationImport(legacyTarget, legacyBundle);
    validateStore(legacyStore);
    assert.equal(legacyStore.company.intro_text_invoice, undefined);
    assert.equal(legacyStore.invoices[0].intro_text, undefined);
    assert.equal(legacyStore.offers[0].intro_text, undefined);
});
