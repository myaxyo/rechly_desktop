const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateInvoice, validateOffer } = require('../out/invoiceValidation');

const fixture = () => ({
    id: 'one',
    invoice_number: 'RE-001',
    client_id: 'client',
    issue_date: '2026-01-01',
    due_date: '2026-01-15',
    status: 'draft',
    items: [{ description: 'Beratung', quantity: 3, price: 19.99, tax_rate_percent: 19 }],
});

const offerFixture = () => ({
    id: 'off-1',
    offer_number: 'AN-001',
    client_id: 'client',
    issue_date: '2026-01-01',
    valid_until: '2026-01-31',
    status: 'draft',
    items: [{ description: 'Beratung', quantity: 1, price: 100, tax_rate_percent: 19 }],
});

test('computes authoritative, cent-rounded totals, ignoring caller totals', () => {
    const result = validateInvoice({ ...fixture(), total_gross: 1 }, [], ['client']);
    assert.equal(result.subtotal, 59.97);
    assert.equal(result.total_vat, 11.39);
    assert.equal(result.total_gross, 71.36);
});

test('rejects duplicate numbers but permits edits to the same invoice', () => {
    assert.throws(() => validateInvoice(fixture(), [{ ...fixture(), id: 'two' }], ['client']), /vergeben/);
    assert.doesNotThrow(() => validateInvoice(fixture(), [fixture()], ['client']));
});

test('rejects missing customers and invalid or reversed dates', () => {
    assert.throws(() => validateInvoice(fixture(), [], []), /Kunden/);
    for (const patch of [{ issue_date: '2026-02-30' }, { due_date: '2025-12-31' }, { due_date: '' }]) {
        assert.throws(() => validateInvoice({ ...fixture(), ...patch }, [], ['client']), /ungültig/);
    }
});

test('rejects invalid positions and applies percentage discounts', () => {
    for (const patch of [{ quantity: 0 }, { quantity: NaN }, { price: NaN }, { tax_rate_percent: 101 }, { description: '' }]) {
        assert.throws(() => validateInvoice({ ...fixture(), items: [{ ...fixture().items[0], ...patch }] }, [], ['client']));
    }
    const result = validateInvoice({
        ...fixture(),
        items: [{ description: 'Rabatt', quantity: 1, price: 100, tax_rate_percent: 19, discount_percent: 10 }],
    }, [], ['client']);
    assert.equal(result.total_gross, 107.1);
});

test('accepts negative-price discount lines and normalizes negative-quantity discount lines', () => {
    const withNegPrice = validateInvoice({
        ...fixture(),
        items: [
            { description: 'Entwicklung', quantity: 1, price: 100, tax_rate_percent: 19 },
            { description: 'Rabatt', quantity: 1, unit_of_measure: 'Pauschal', price: -10, tax_rate_percent: 19, is_discount: true },
        ],
    }, [], ['client']);
    assert.equal(withNegPrice.subtotal, 90);
    assert.equal(withNegPrice.total_vat, 17.1);
    assert.equal(withNegPrice.total_gross, 107.1);
    assert.equal(withNegPrice.items[1].is_discount, true);
    assert.equal(withNegPrice.items[1].total, -10);

    // Negative quantity with positive price is normalized to positive qty + negative price
    const withNegQty = validateInvoice({
        ...fixture(),
        items: [
            { description: 'Entwicklung', quantity: 1, price: 100, tax_rate_percent: 19 },
            { description: 'Rabatt', quantity: -1, unit_of_measure: 'Pauschal', price: 10, tax_rate_percent: 19 },
        ],
    }, [], ['client']);
    assert.equal(withNegQty.items[1].quantity, 1);
    assert.equal(withNegQty.items[1].price, -10);
    assert.equal(withNegQty.subtotal, 90);
    assert.equal(withNegQty.total_vat, 17.1);
    assert.equal(withNegQty.total_gross, 107.1);
});

test('rejects both-negative quantity & price and rejects negative invoice grand total', () => {
    assert.throws(() => validateInvoice({
        ...fixture(),
        items: [
            { description: 'Entwicklung', quantity: 1, price: 100, tax_rate_percent: 19 },
            { description: 'Doppelt negativ', quantity: -1, price: -10, tax_rate_percent: 19 },
        ],
    }, [], ['client']), /nicht beide negativ/);

    assert.throws(() => validateInvoice({
        ...fixture(),
        items: [
            { description: 'Kleinleistung', quantity: 1, price: 10, tax_rate_percent: 19 },
            { description: 'Zu großer Rabatt', quantity: 1, price: -50, tax_rate_percent: 19, is_discount: true },
        ],
    }, [], ['client']), /darf nicht negativ sein/);

    // 100% discount resulting in exactly 0.00 is permitted
    const zeroGross = validateInvoice({
        ...fixture(),
        items: [
            { description: 'Leistung', quantity: 1, price: 50, tax_rate_percent: 19 },
            { description: '100% Rabatt', quantity: 1, price: -50, tax_rate_percent: 19, is_discount: true },
        ],
    }, [], ['client']);
    assert.equal(zeroGross.subtotal, 0);
    assert.equal(zeroGross.total_vat, 0);
    assert.equal(zeroGross.total_gross, 0);
});

test('computes mixed-rate (19% and 7%) per-rate VAT correctly with discount lines', () => {
    const mixed = validateInvoice({
        ...fixture(),
        items: [
            { description: 'Beratung', quantity: 1, price: 200, tax_rate_percent: 19 },
            { description: 'Rabatt Beratung', quantity: 1, price: -20, tax_rate_percent: 19, is_discount: true },
            { description: 'Buch', quantity: 1, price: 100, tax_rate_percent: 7 },
            { description: 'Rabatt Buch', quantity: 1, price: -10, tax_rate_percent: 7, is_discount: true },
        ],
    }, [], ['client']);
    // 180 * 19% = 34.20; 90 * 7% = 6.30 -> subtotal 270, vat 40.50, gross 310.50
    assert.equal(mixed.subtotal, 270);
    assert.equal(mixed.total_vat, 40.5);
    assert.equal(mixed.total_gross, 310.5);
});

test('validateOffer validates discount lines and rejects invalid offers', () => {
    const valid = validateOffer({
        ...offerFixture(),
        items: [
            { description: 'Übersetzung', quantity: 1, price: 200, tax_rate_percent: 19 },
            { description: 'Neukundenrabatt', quantity: 1, price: -25, tax_rate_percent: 19, is_discount: true },
        ],
    }, [], ['client']);
    assert.equal(valid.subtotal, 175);
    assert.equal(valid.total_vat, 33.25);
    assert.equal(valid.total_gross, 208.25);

    assert.throws(() => validateOffer({
        ...offerFixture(),
        items: [{ description: 'Bad', quantity: -2, price: -10, tax_rate_percent: 19 }],
    }, [], ['client']), /nicht beide negativ/);

    assert.throws(() => validateOffer({
        ...offerFixture(),
        items: [{ description: 'Too negative', quantity: 1, price: -10, tax_rate_percent: 19 }],
    }, [], ['client']), /darf nicht negativ sein/);
});

test('validates optional reference fields (trim, max 200 chars, no control chars)', () => {
    const valid = validateInvoice({
        ...fixture(),
        purchase_order_ref: '  PO-2026-42  ',
        project_ref: 'BV Hauptstraße 12',
        contract_ref: 'V-2026-01',
        buyer_reference: 'AZ 123/26',
    }, [], ['client']);
    assert.equal(valid.purchase_order_ref, 'PO-2026-42');
    assert.equal(valid.project_ref, 'BV Hauptstraße 12');
    assert.equal(valid.contract_ref, 'V-2026-01');
    assert.equal(valid.buyer_reference, 'AZ 123/26');

    const emptyCleared = validateInvoice({
        ...fixture(),
        purchase_order_ref: '   ',
        project_ref: '',
    }, [], ['client']);
    assert.equal('purchase_order_ref' in emptyCleared, false);
    assert.equal('project_ref' in emptyCleared, false);

    assert.throws(() => validateInvoice({ ...fixture(), purchase_order_ref: 'x'.repeat(201) }, [], ['client']), /maximal 200 Zeichen/);
    assert.throws(() => validateInvoice({ ...fixture(), project_ref: 'bad\u0007ctrl' }, [], ['client']), /Steuerzeichen/);
    assert.throws(() => validateOffer({ ...offerFixture(), contract_ref: 'line1\nline2' }, [], ['client']), /Steuerzeichen/);
});
