const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadUi } = require('./uiHarness.cjs');
const { icon, names } = require('../ui/icons.js');

const ui = (file) => fs.readFileSync(path.join(__dirname, '..', 'ui', file), 'utf8');

// Pictographic emoji and dingbats. Arrows (↗ ⇄ →), the pencil glyph ✎ and the AI status dots (⚪ 🟢) stay allowed.
const EMOJI = /[\u2600-\u26A9\u26AB-\u270D\u270F-\u27BF\u2B07\u2B50\u23F3\u21A9\u{1F300}-\u{1F7E1}\u{1F7E3}-\u{1FAFF}]/u;

test('every icon is decorative SVG in the current text colour', () => {
    assert.ok(names.length >= 40);
    for (const name of names) {
        const svg = icon(name);
        assert.match(svg, /^<svg class="ic" viewBox="0 0 24 24"/, name);
        assert.match(svg, /stroke="currentColor"/, name);
        assert.match(svg, /aria-hidden="true"/, name);
        assert.ok(svg.endsWith('</svg>'), name);
    }
});

test('unknown icon names render nothing', () => {
    assert.equal(icon('does-not-exist'), '');
    assert.equal(icon('toString'), '');
    assert.equal(icon(''), '');
});

test('a labelled icon is announced and its label is escaped', () => {
    const svg = icon('alert', { label: 'Achtung <b>"x"</b>' });
    assert.match(svg, /role="img"/);
    assert.match(svg, /aria-label="Achtung &lt;b&gt;&quot;x&quot;&lt;\/b&gt;"/);
    assert.doesNotMatch(svg, /aria-hidden/);
});

test('no emoji left in the app screens (printed documents keep their own text)', () => {
    const offenders = [];
    const files = fs.readdirSync(path.join(__dirname, '..', 'ui'))
        .filter((f) => (f.endsWith('.js') || f.endsWith('.html')) && !f.startsWith('i18n'));
    for (const file of files) {
        // DT() strings are printed document text and are checked by the document tests.
        const code = ui(file).replace(/\bDT\(\s*(['"])(?:\\.|(?!\1).)*\1/g, 'DT()');
        code.split('\n').forEach((line, i) => {
            // Modern template captions (inside the printed sheet, unchanged on purpose).
            if (/\$\{printLabels\.(recipientCaps|detailsCaps)\}/.test(line)) return;
            if (EMOJI.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim().slice(0, 80)}`);
        });
    }
    assert.deepEqual(offenders, []);
});

test('renderer buttons use the shared icons', () => {
    const app = loadUi();
    const html = app.run(`buildInvoiceItemRowHtml({ description: 'Beratung', quantity: 1, unit_price: 100, vat_rate: 19 })`);
    assert.match(html, /aria-label="Position duplizieren"[^>]*><svg class="ic"/);
    assert.match(html, /aria-label="Position löschen"[^>]*><svg class="ic"/);
});
