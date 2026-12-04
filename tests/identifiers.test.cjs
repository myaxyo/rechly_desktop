const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
    validGTIN,
    parseGTIN,
    parseIdentifier,
    parseDeliveryLocation,
    parseEInvoiceData,
    formatPartyIdentifierText,
    formatDeliveryLocationText,
} = require("../out/identifiers");
const { validateStore } = require("../out/storageValidation");
const { getDefaultStore } = require("../out/storeDefaults");
const { createRechlyBackupBundle, executeMigrationImport } = require("../out/migration");

test("validGTIN validates 8, 12, 13, and 14 digit GS1 check digits including leading zeros", () => {
    assert.equal(validGTIN("4006381333931"), true);
    assert.equal(validGTIN("0012345678905"), true);
    assert.equal(validGTIN("96385074"), true);
    assert.equal(validGTIN("036000291452"), true);
    assert.equal(validGTIN("00012345600012"), true);
    assert.equal(validGTIN("4006381333932"), false);
    assert.equal(validGTIN("12345"), false);
    assert.equal(parseGTIN("0012345678905"), "0012345678905");
    assert.throws(() => parseGTIN("4006381333932"), /GTIN: 8, 12, 13 oder 14 Ziffern/);
});

test("parseIdentifier validates GLN (0088), schemeless IDs, and rejects invalid check digits or unsupported schemes", () => {
    assert.deepEqual(parseIdentifier({ value: "4006381333931", scheme: "0088" }), {
        value: "4006381333931",
        scheme: "0088",
    });
    assert.deepEqual(parseIdentifier({ value: "KD-10042" }), { value: "KD-10042" });
    assert.equal(parseIdentifier({ value: "   ", scheme: "0088" }), undefined);
    assert.throws(
        () => parseIdentifier({ value: "4006381333932", scheme: "0088" }),
        /GLN: 13 Ziffern mit gültiger Prüfziffer erforderlich\./,
    );
    assert.throws(
        () => parseIdentifier({ value: "12345678", scheme: "0088" }),
        /GLN: 13 Ziffern mit gültiger Prüfziffer erforderlich\./,
    );
    assert.throws(
        () => parseIdentifier({ value: "4006381333931", scheme: "0060" }),
        /Unterstütztes Schema: GLN \(0088\) oder ohne Schema\./,
    );
});

test("parseDeliveryLocation and parseEInvoiceData validate addresses, ISO country codes, and delivery GLN", () => {
    const loc = parseDeliveryLocation({
        name: "Filiale Nord",
        street: "Lagerweg 9",
        postal_code: "20095",
        city: "Hamburg",
        country: "de",
        identifier: { value: "4006381333931", scheme: "0088" },
    });
    assert.equal(loc.country, "DE");
    assert.equal(loc.identifier.value, "4006381333931");

    assert.throws(
        () => parseDeliveryLocation({ name: "X", street: "Y", postal_code: "10115", city: "Berlin", country: "ZZ" }),
        /Lieferort: Name, Straße, PLZ, Ort und zweistelliges Länderkürzel erforderlich\./,
    );

    const parsed = parseEInvoiceData({
        seller_identifier: { value: "4006381333931", scheme: "0088" },
        buyer_identifier: { value: "4012345000009", scheme: "0088" },
        delivery: loc,
    });
    assert.equal(parsed.seller_identifier.value, "4006381333931");
    assert.equal(parsed.buyer_identifier.value, "4012345000009");
    assert.equal(parsed.delivery.name, "Filiale Nord");
});

test("plain PDF identifier formatters omit technical 0088 and BT- prefixes", () => {
    const glnText = formatPartyIdentifierText({ value: "4012345000009", scheme: "0088" });
    assert.equal(glnText, "GLN: 4012345000009");
    assert.equal(glnText.includes("0088"), false);
    assert.equal(glnText.includes("BT-"), false);

    const deliveryText = formatDeliveryLocationText({
        name: "Filiale Nord",
        street: "Lagerweg 9",
        postal_code: "20095",
        city: "Hamburg",
        country: "DE",
        identifier: { value: "4006381333931", scheme: "0088" },
    });
    assert.equal(deliveryText, "Filiale Nord, Lagerweg 9, 20095 Hamburg (GLN: 4006381333931)");
    assert.equal(deliveryText.includes("0088"), false);
    assert.equal(deliveryText.includes("BT-"), false);
});

test("store validation and backup bundle round-trip seller GLN, buyer GLN, and delivery locations", () => {
    const source = getDefaultStore();
    source.company.name = "GLN Handel GmbH";
    source.company.vat_id = "DE111222333";
    source.company.seller_identifier = { value: "4006381333931", scheme: "0088" };
    source.clients[0].buyer_identifier = { value: "4012345000009", scheme: "0088" };
    source.clients[0].delivery_locations = [
        {
            name: "Lager Süd",
            street: "Industriestr. 4",
            postal_code: "80331",
            city: "München",
            country: "DE",
            identifier: { value: "0012345678905", scheme: "0088" },
        },
    ];
    source.invoices[0].e_invoice = {
        seller_identifier: { value: "4006381333931", scheme: "0088" },
        buyer_identifier: { value: "4012345000009", scheme: "0088" },
        delivery: source.clients[0].delivery_locations[0],
    };

    validateStore(source);
    const bundle = createRechlyBackupBundle(source);
    assert.deepEqual(bundle.company.seller_identifier, { value: "4006381333931", scheme: "0088" });
    assert.deepEqual(bundle.clients[0].buyer_identifier, { value: "4012345000009", scheme: "0088" });
    assert.equal(bundle.invoices[0].e_invoice.delivery.name, "Lager Süd");

    const freshTarget = getDefaultStore();
    freshTarget.clients = [];
    freshTarget.invoices = [];
    const { updatedStore } = executeMigrationImport(freshTarget, bundle);
    validateStore(updatedStore);
    assert.equal(updatedStore.company.seller_identifier.value, "4006381333931");
    assert.equal(updatedStore.clients[0].buyer_identifier.value, "4012345000009");
    assert.equal(updatedStore.clients[0].delivery_locations[0].name, "Lager Süd");
    assert.equal(updatedStore.invoices[0].e_invoice.delivery.identifier.value, "0012345678905");
});
