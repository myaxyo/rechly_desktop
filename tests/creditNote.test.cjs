const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
    validateInvoice,
    computeTotalPrepaid,
    computeDuePayableAmount,
    signedInvoiceAmount,
} = require("../out/invoiceValidation");
const {
    getNextInvoiceNumber,
    getNextCreditNoteNumber,
} = require("../out/invoiceNumbering");
const { invoicePaymentQr } = require("../out/invoicePayment");
const { generateDatevExport } = require("../out/eRechnung");
const { projectReports } = require("../out/worklog");
const { validateStore } = require("../out/storageValidation");
const { getDefaultStore } = require("../out/storeDefaults");
const { createRechlyBackupBundle, executeMigrationImport } = require("../out/migration");

const baseInv = () => ({
    id: "inv-cn-1",
    invoice_number: "GS-2026-001",
    document_type: "credit_note",
    preceding_invoice_number: "RE-2026-001",
    preceding_invoice_date: "2026-11-15",
    client_id: "client-1",
    issue_date: "2026-12-04",
    due_date: "2026-12-04",
    status: "paid",
    items: [{ description: "Storno Beratung", quantity: 1, price: 200, tax_rate_percent: 19 }],
});

test("credit notes validate with TypeCode 381 metadata and separate GS- numbering sequence", () => {
    const validated = validateInvoice(baseInv(), [], ["client-1"]);
    assert.equal(validated.document_type, "credit_note");
    assert.equal(validated.preceding_invoice_number, "RE-2026-001");
    assert.equal(validated.preceding_invoice_date, "2026-11-15");
    assert.equal(validated.total_gross, 238);
    assert.equal(signedInvoiceAmount(validated, "total_gross"), -238);

    assert.throws(
        () => validateInvoice({ ...baseInv(), preceding_invoice_date: "2026-02-30" }, [], ["client-1"]),
        /Datum der Bezugsrechnung/,
    );

    const invoices = [
        { id: "i1", invoice_number: "RE-2026-005", document_type: "invoice" },
        { id: "i2", invoice_number: "GS-2026-001", document_type: "credit_note" },
        { id: "i3", invoice_number: "GS-2026-002", document_type: "credit_note" },
    ];
    assert.equal(getNextCreditNoteNumber({ invoices }, new Date("2026-12-04")), "GS-2026-003");
    assert.equal(
        getNextInvoiceNumber({ company: { invoice_number_pattern: "RE-{YYYY}-{###}", next_invoice_number: 1 }, invoices }, new Date("2026-12-04")),
        "RE-2026-006",
    );
});

test("prepayments validate, compute due payable, and reject over-prepayment", () => {
    const finalInv = validateInvoice(
        {
            id: "inv-final-1",
            invoice_number: "RE-2026-100",
            client_id: "client-1",
            issue_date: "2026-12-04",
            due_date: "2026-12-18",
            status: "sent",
            items: [{ description: "Gesamtprojekt", quantity: 1, price: 1000, tax_rate_percent: 19 }],
            prepayments: [
                { date: "2026-10-01", amount: 300, invoice_number: "RE-2026-050", reference: "1. Abschlag" },
                { date: "2026-11-01", amount: 250, invoice_number: "RE-2026-075", reference: "2. Abschlag" },
            ],
        },
        [],
        ["client-1"],
    );
    assert.equal(finalInv.total_gross, 1190);
    assert.equal(computeTotalPrepaid(finalInv.prepayments), 550);
    assert.equal(computeDuePayableAmount(finalInv), 640);

    // Prepayment exceeding gross total is rejected
    assert.throws(
        () =>
            validateInvoice(
                {
                    ...finalInv,
                    prepayments: [{ date: "2026-11-01", amount: 1200 }],
                },
                [],
                ["client-1"],
            ),
        /darf den Bruttobetrag nicht übersteigen/,
    );

    assert.throws(
        () =>
            validateInvoice(
                {
                    ...finalInv,
                    prepayments: [{ date: "2026-11-01", amount: 0 }],
                },
                [],
                ["client-1"],
            ),
        /größer als null/,
    );
});

test("GiroCode is suppressed on credit notes and fully prepaid invoices, and uses remaining due amount on partial prepayments", async () => {
    const company = {
        name: "Muster GmbH",
        bank_iban: "DE89370400440532013000",
        bank_bic: "COBADEFFXXX",
        show_payment_qr: true,
    };

    // Credit note -> never gets a GiroCode
    const cnQr = await invoicePaymentQr({ ...baseInv(), status: "sent", total_gross: 238 }, company);
    assert.equal(cnQr, null);

    // Fully prepaid invoice -> due payable 0 -> no GiroCode
    const fullyPrepaidQr = await invoicePaymentQr(
        {
            id: "inv-full",
            invoice_number: "RE-2026-200",
            status: "sent",
            total_gross: 500,
            prepayments: [{ date: "2026-11-01", amount: 500 }],
        },
        company,
    );
    assert.equal(fullyPrepaidQr, null);

    // Partially prepaid invoice -> QR generated for remaining 640 EUR (distinct from 1190 EUR)
    const partialQr = await invoicePaymentQr(
        {
            id: "inv-part",
            invoice_number: "RE-2026-201",
            status: "sent",
            total_gross: 1190,
            prepayments: [
                { date: "2026-10-01", amount: 300 },
                { date: "2026-11-01", amount: 250 },
            ],
        },
        company,
    );
    const fullQr = await invoicePaymentQr(
        { id: "inv-part", invoice_number: "RE-2026-201", status: "sent", total_gross: 1190 },
        company,
    );
    assert.ok(partialQr && partialQr.startsWith("data:image/png;base64,"));
    assert.notEqual(partialQr, fullQr, "GiroCode must encode remaining due amount (640 EUR), not full gross (1190 EUR)");
});

test("credit notes subtract from project revenue reports and emit Haben (H) in DATEV export", () => {
    const store = getDefaultStore();
    store.business = {
        projects: [{ id: "proj-1", name: "Website", client_id: store.clients[0].id, status: "active", budget: 2000 }],
        tasks: [],
        documents: [],
    };
    store.invoices = [
        {
            id: "i1",
            project_id: "proj-1",
            invoice_number: "RE-2026-010",
            client_id: store.clients[0].id,
            issue_date: "2026-12-01",
            due_date: "2026-12-15",
            status: "paid",
            subtotal: 1000,
            total_vat: 190,
            total_gross: 1190,
            items: [{ description: "Build", quantity: 1, price: 1000, tax_rate_percent: 19 }],
        },
        {
            id: "i2",
            project_id: "proj-1",
            document_type: "credit_note",
            preceding_invoice_number: "RE-2026-010",
            invoice_number: "GS-2026-001",
            client_id: store.clients[0].id,
            issue_date: "2026-12-04",
            due_date: "2026-12-04",
            status: "paid",
            subtotal: 200,
            total_vat: 38,
            total_gross: 238,
            items: [{ description: "Teilgutschrift", quantity: 1, price: 200, tax_rate_percent: 19 }],
        },
    ];
    const [report] = projectReports(store);
    assert.equal(report.invoiced, 800);
    assert.equal(report.paid, 800);

    const datev = generateDatevExport(store.invoices, store.company);
    assert.ok(datev.includes('1190,00;"S";"EUR"'));
    assert.ok(datev.includes('238,00;"H";"EUR"'));
    assert.ok(datev.includes('"Gutschrift GS-2026-001"'));
});

test("storage validation and backup bundle round-trip credit notes and prepayments", () => {
    const source = getDefaultStore();
    source.company.name = "Schlussrechnung GmbH";
    source.company.vat_id = "DE777888999";
    source.invoices = [
        {
            id: "inv-final",
            invoice_number: "RE-2026-300",
            client_id: source.clients[0].id,
            issue_date: "2026-12-04",
            due_date: "2026-12-18",
            status: "sent",
            subtotal: 1000,
            total_vat: 190,
            total_gross: 1190,
            prepayments: [
                { date: "2026-10-01", amount: 300, invoice_number: "RE-2026-100", reference: "Anzahlung 1" },
                { date: "2026-11-01", amount: 250, invoice_number: "RE-2026-200", reference: "Anzahlung 2" },
            ],
            items: [{ description: "Leistung", quantity: 1, price: 1000, tax_rate_percent: 19 }],
        },
        {
            id: "inv-cn",
            document_type: "credit_note",
            preceding_invoice_number: "RE-2026-300",
            preceding_invoice_date: "2026-12-04",
            invoice_number: "GS-2026-001",
            client_id: source.clients[0].id,
            issue_date: "2026-12-05",
            due_date: "2026-12-05",
            status: "paid",
            subtotal: 100,
            total_vat: 19,
            total_gross: 119,
            items: [{ description: "Gutschrift", quantity: 1, price: 100, tax_rate_percent: 19 }],
        },
    ];

    validateStore(source);
    const bundle = createRechlyBackupBundle(source);
    assert.equal(bundle.invoices[0].prepayments.length, 2);
    assert.equal(bundle.invoices[1].document_type, "credit_note");
    assert.equal(bundle.invoices[1].preceding_invoice_number, "RE-2026-300");

    const target = getDefaultStore();
    target.invoices = [];
    const { updatedStore } = executeMigrationImport(target, bundle);
    validateStore(updatedStore);
    const importedCn = updatedStore.invoices.find((i) => i.invoice_number === "GS-2026-001");
    const importedFinal = updatedStore.invoices.find((i) => i.invoice_number === "RE-2026-300");
    assert.equal(importedCn.document_type, "credit_note");
    assert.equal(importedCn.preceding_invoice_number, "RE-2026-300");
    assert.equal(importedCn.preceding_invoice_date, "2026-12-04");
    assert.equal(importedFinal.prepayments.length, 2);
    assert.equal(importedFinal.prepayments[0].amount, 300);
    assert.equal(importedFinal.prepayments[1].amount, 250);
});
