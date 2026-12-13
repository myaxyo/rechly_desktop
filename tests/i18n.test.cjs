const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const runtime = require('../ui/i18n.js');
const dictionary = require('../ui/i18n-en.js');

test('German stays the default and English is opt-in per language', () => {
    runtime.setLanguages({ ui: 'de', document: 'de' });
    assert.equal(runtime.T('Rechnung'), 'Rechnung');
    runtime.setLanguages({ ui: 'en', document: 'de' });
    assert.equal(runtime.T('Rechnung'), 'Invoice');
    assert.equal(runtime.DT('Rechnung'), 'Rechnung');
    runtime.setLanguages({ ui: 'de', document: 'en' });
    assert.equal(runtime.T('Rechnung'), 'Rechnung');
    assert.equal(runtime.DT('Rechnung'), 'Invoice');
    runtime.setLanguages({ ui: 'de', document: 'de' });
});

test('placeholders are filled and unknown strings fall back to German', () => {
    runtime.setLanguages({ ui: 'en', document: 'en' });
    assert.equal(runtime.T('Projekt: {0}', ['Website']), 'Project: Website');
    assert.equal(runtime.T('Nicht übersetzter Text {0}', ['X']), 'Nicht übersetzter Text X');
    assert.equal(runtime.normalizeLanguage('fr'), 'de');
    assert.equal(runtime.locale('en'), 'en-GB');
    runtime.setLanguages({ ui: 'de', document: 'de' });
});

test('every English entry keeps the placeholders of its German key', () => {
    for (const [key, value] of Object.entries(dictionary)) {
        const want = (key.match(/\{\w+\}/g) || []).sort().join(',');
        const got = (value.match(/\{\w+\}/g) || []).sort().join(',');
        assert.equal(got, want, `placeholder mismatch for "${key}"`);
        assert.ok(value.trim(), `empty translation for "${key}"`);
    }
});

test('every T()/DT() string literal in the app has an English translation', () => {
    const files = [
        ...fs.readdirSync(path.join(__dirname, '..', 'ui')).filter((f) => f.endsWith('.js') && !f.startsWith('i18n')).map((f) => path.join('ui', f)),
        ...fs.readdirSync(path.join(__dirname, '..', 'src')).filter((f) => f.endsWith('.ts')).map((f) => path.join('src', f)),
    ];
    const missing = [];
    const pattern = /\b(?:T|DT)\(\s*(['"])((?:\\.|(?!\1).)*)\1/g;
    for (const file of files) {
        const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
        for (const match of code.matchAll(pattern)) {
            const raw = match[2].replace(/\\(['"\\])/g, '$1').replace(/\\n/g, '\n');
            const key = raw.replace(/\s+/g, ' ').trim();
            if (key && !(key in dictionary)) missing.push(`${file}: ${key}`);
        }
    }
    assert.deepEqual(missing, []);
});
