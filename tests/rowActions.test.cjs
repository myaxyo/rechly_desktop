const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadUi, textOf } = require('./uiHarness.cjs');

const ui = loadUi();
const today = ui.run('localToday()');
const past = '2020-01-15';

/** Split a row's action HTML into visible button labels and "Mehr" menu labels. */
function actions(html) {
    const at = html.indexOf('<div class="row-menu"');
    const visiblePart = at === -1 ? html : html.slice(0, at);
    const menuPart = at === -1 ? '' : html.slice(at);
    const visible = [...visiblePart.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((m) => textOf(m[1]).trim());
    const menu = [...menuPart.matchAll(/role="menuitem"[^>]*>([\s\S]*?)<\/button>/g)].map((m) => textOf(m[1]).trim());
    return { visible, menu, html };
}
const invoice = (extra) => ({ id: 'inv-1', invoice_number: 'RE-2026-001', status: 'draft', document_type: 'invoice', issue_date: today, due_date: today, total_gross: 119, ...extra });
const rowOf = (inv) => actions(ui.run('invoiceRowActions(__input)', inv));

test('draft invoice: PDF and Bearbeiten, the rest in the menu incl. Löschen', () => {
    const { visible, menu } = rowOf(invoice());
    assert.deepEqual(visible, ['PDF', 'Bearbeiten']);
    assert.deepEqual(menu, ['Per E-Mail senden', 'ZUGFeRD (PDF)', 'XRechnung (XML)', 'Gutschrift', 'Duplizieren', 'Löschen']);
});

test('open invoice: one click to mark it paid, no Löschen (locked)', () => {
    const { visible, menu, html } = rowOf(invoice({ status: 'sent' }));
    assert.deepEqual(visible, ['PDF', 'Als bezahlt']);
    assert.match(html, /setInvoiceStatus\('inv-1', 'paid'\)/);
    assert.deepEqual(menu, ['Per E-Mail senden', 'ZUGFeRD (PDF)', 'XRechnung (XML)', 'Gutschrift', 'Duplizieren']);
});

test('overdue invoice: the payment reminder is visible, Als bezahlt moves to the menu', () => {
    const { visible, menu } = rowOf(invoice({ status: 'sent', due_date: past, issue_date: past }));
    assert.equal(visible.length, 2);
    assert.equal(visible[0], 'PDF');
    assert.equal(visible[1], 'Zahlungserinnerung');
    assert.deepEqual(menu, ['Als bezahlt', 'Per E-Mail senden', 'ZUGFeRD (PDF)', 'XRechnung (XML)', 'Gutschrift', 'Duplizieren']);
});

test('paid invoice: Gutschrift is visible', () => {
    const { visible, menu } = rowOf(invoice({ status: 'paid' }));
    assert.deepEqual(visible, ['PDF', 'Gutschrift']);
    assert.deepEqual(menu, ['Zahlungsdatum ändern', 'Per E-Mail senden', 'ZUGFeRD (PDF)', 'XRechnung (XML)', 'Duplizieren']);
});

test('credit note: never offers a credit note of a credit note or a payment reminder', () => {
    for (const status of ['draft', 'sent', 'paid']) {
        const { visible, menu } = rowOf(invoice({ status, document_type: 'credit_note', due_date: past }));
        const all = [...visible, ...menu];
        assert.ok(!all.includes('Gutschrift'), status);
        assert.ok(!all.includes('Zahlungserinnerung'), status);
        assert.ok(!all.includes('Als bezahlt'), status);
        assert.equal(all.includes('Löschen'), status === 'draft', status);
    }
});

test('the menu button is labelled with the document number and starts closed', () => {
    const { html } = rowOf(invoice({ invoice_number: 'RE-<b>1</b>' }));
    assert.match(html, /aria-haspopup="menu"/);
    assert.match(html, /aria-expanded="false"/);
    assert.match(html, /role="menu"[^>]*hidden/);
    assert.match(html, /aria-label="Weitere Aktionen für RE-&lt;b&gt;1&lt;\/b&gt;"/);
    assert.doesNotMatch(html, /<b>1<\/b>/);
});

test('offers: PDF plus the next step, the rest in the menu', () => {
    const offer = (status) => ({ id: 'off-1', offer_number: 'AN-2026-001', status, issue_date: today, valid_until: today, total_gross: 119 });
    const rowOfOffer = (o) => actions(ui.run('offerRowActions(__input)', o));
    assert.deepEqual(rowOfOffer(offer('draft')).visible, ['PDF', 'Bearbeiten']);
    assert.deepEqual(rowOfOffer(offer('draft')).menu, ['In Rechnung umwandeln', 'Löschen']);
    assert.deepEqual(rowOfOffer(offer('accepted')).visible, ['PDF', 'In Rechnung umwandeln']);
    assert.deepEqual(rowOfOffer(offer('accepted')).menu, ['Bearbeiten', 'Löschen']);
    assert.deepEqual(rowOfOffer(offer('converted')).visible, ['PDF']);
    assert.deepEqual(rowOfOffer(offer('converted')).menu, ['Löschen']);
});
