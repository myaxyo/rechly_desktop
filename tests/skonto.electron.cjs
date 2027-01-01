// Skonto on invoices: editor, printed sentence, payment with Skonto. Run after npm run build.
// RECHLY_HEADLESS=1 supports Linux CI without X11; RECHLY_SHOTS=<folder> saves pictures.
const { _electron } = require(process.env.RECHLY_PLAYWRIGHT_PATH || "playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const root = path.resolve(__dirname, "..");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-skonto-"));
const plain = (text) => text.replace(/\u00a0/g, " ");

(async () => {
    const app = await _electron.launch({
        executablePath: require("electron"),
        args: [
            root,
            "--no-sandbox",
            "--disable-gpu",
            "--user-data-dir=" + profile,
            ...(process.env.RECHLY_HEADLESS === "1" ? ["--ozone-platform=headless"] : []),
        ],
    });
    try {
        const page = await app.firstWindow();
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("dialog", (dialog) => dialog.accept());
        const shot = async (name) => {
            if (!process.env.RECHLY_SHOTS) return;
            await page.evaluate(() => document.getElementById("toast").classList.remove("show"));
            await page.waitForTimeout(500);
            await page.screenshot({ path: path.join(process.env.RECHLY_SHOTS, name) });
        };
        const hint = async () => plain(await page.locator("#inv-skonto-hint").innerText());
        const invoiceByNumber = (number) => page.evaluate(async (n) => (await window.rechly.getStore()).invoices.find((i) => i.invoice_number === n), number);
        await page.waitForFunction(() => window.rechly);
        await page.evaluate(() => window.rechly.completeOnboarding({ cloud_ai_opt_in: false, remove_sample_data: false }));
        await page.reload();
        await page.waitForSelector(".business-hero");

        // Editor: the hint shows the printed sentence and follows every change.
        const fill = async (number, percent, days) => {
            await page.evaluate(() => createNewInvoice());
            await page.waitForSelector("#inv-items-body tr");
            await page.fill("#inv-num", number);
            await page.fill("#inv-date", "2026-12-22");
            await page.fill("#inv-due", "2027-01-21");
            await page.fill("#inv-terms", "Zahlbar innerhalb von 30 Tagen.");
            await page.fill("#inv-items-body tr .item-qty", "10");
            await page.fill("#inv-items-body tr .item-price", "100");
            await page.fill("#inv-skonto-percent", percent);
            await page.fill("#inv-skonto-days", days);
        };
        await fill("SK-1", "2", "");
        assert.match(await hint(), /Prozentsatz und Tage angeben/);
        await page.click("#save-document");
        assert.equal(await page.evaluate(() => document.activeElement.id), "inv-skonto-days", "saving points to the empty field");
        await page.fill("#inv-skonto-days", "40");
        assert.match(await hint(), /nicht nach dem Fälligkeitsdatum/);
        await page.fill("#inv-skonto-days", "10");
        const sentence = "2 % Skonto bei Zahlung bis 01.01.2027 (innerhalb von 10 Tagen): 23,80 € Abzug, Zahlbetrag 1.166,20 €.";
        assert.equal(await hint(), `So steht es auf der Rechnung: ${sentence}`);
        await page.fill("#inv-terms", "2 % Skonto, 30 Tage netto");
        assert.equal(await page.locator("#inv-skonto-double").isVisible(), true, "a second Skonto in the text is pointed out");
        await page.fill("#inv-terms", "Zahlbar innerhalb von 30 Tagen.");
        assert.equal(await page.locator("#inv-skonto-double").isVisible(), false);
        await page.selectOption("#inv-doc-type", "credit_note");
        assert.equal(await page.locator("#inv-skonto-section").isVisible(), false, "no Skonto on credit notes");
        await page.selectOption("#inv-doc-type", "invoice");
        await page.fill("#inv-num", "SK-1");
        await page.locator("#inv-skonto-section").scrollIntoViewIfNeeded();
        await shot("1-formular.png");
        await page.click("#save-document");
        await page.waitForFunction(() => currentView === "invoices");
        const saved = await invoiceByNumber("SK-1");
        assert.deepEqual([saved.skonto_percent, saved.skonto_days, saved.total_gross], [2, 10, 1190]);

        // A draft opens with its values, and a copy keeps them.
        await page.evaluate((id) => editInvoice(id), saved.id);
        assert.deepEqual(await page.evaluate(() => [document.getElementById("inv-skonto-percent").value, document.getElementById("inv-skonto-days").value]), ["2", "10"]);
        assert.match(await hint(), /So steht es auf der Rechnung/);
        await page.evaluate((id) => duplicateInvoice(id), saved.id);
        assert.equal(await page.inputValue("#inv-skonto-percent"), "2");
        await page.evaluate(() => showView("invoices"));

        // Printed document
        await page.evaluate((id) => previewInvoice(id), saved.id);
        assert.ok(plain(await page.locator("#print-sheet-content").innerText()).includes(sentence));
        await page.locator("#print-sheet-content .skonto-line").scrollIntoViewIfNeeded();
        await shot("2-rechnung.png");
        await page.evaluate(() => { document.getElementById("print-modal").style.display = "none"; });

        // Payment: cancelling changes nothing, saving stores day and deduction.
        await page.evaluate((id) => setInvoiceStatus(id, "sent"), saved.id);
        await page.evaluate((id) => setInvoiceStatus(id, "paid"), saved.id);
        await page.waitForSelector("#modal-payment", { state: "visible" });
        await page.keyboard.press("Escape");
        assert.equal((await invoiceByNumber("SK-1")).status, "sent");
        await page.evaluate((id) => setInvoiceStatus(id, "paid"), saved.id);
        await page.fill("#modal-payment-date", "2027-01-05");
        assert.equal(await page.locator("#modal-payment-late").isVisible(), false);
        await page.click('#modal-payment-options input[value="skonto"]');
        assert.match(await page.locator("#modal-payment-late").innerText(), /endete am 01\.01\.2027/);
        await page.fill("#modal-payment-date", "2026-12-30");
        assert.equal(await page.locator("#modal-payment-late").isVisible(), false);
        await shot("3-zahlung.png");
        await page.click("#modal-payment-save");
        await page.waitForSelector("#modal-payment", { state: "hidden" });
        const paid = await invoiceByNumber("SK-1");
        assert.deepEqual([paid.status, paid.paid_at, paid.skonto_taken, "with_skonto" in paid], ["paid", "2026-12-30", 23.8, false]);
        assert.match(plain(await page.locator("#list-results").innerText()), /23,80 € Skonto abgezogen/);
        await shot("4-liste.png");
        await page.evaluate((id) => previewInvoice(id), saved.id);
        assert.match(plain(await page.locator("#print-sheet-content").innerText()), /Mit Skonto bezahlt: 23,80 € abgezogen, 1\.166,20 € erhalten\./);
        await page.evaluate(() => { document.getElementById("print-modal").style.display = "none"; });

        // Saving a new invoice as paid asks as well.
        await fill("SK-2", "2,5", "8");
        await page.selectOption("#inv-status", "paid");
        await page.click("#save-document");
        await page.waitForSelector("#modal-payment", { state: "visible" });
        await page.click("#modal-payment-save");
        await page.waitForFunction(() => currentView === "invoices");
        const second = await invoiceByNumber("SK-2");
        assert.deepEqual([second.status, second.skonto_percent, "skonto_taken" in second], ["paid", 2.5, false]);

        // Without Skonto only the day is asked; Enter confirms today.
        await fill("SK-3", "", "");
        await page.selectOption("#inv-status", "paid");
        await page.click("#save-document");
        await page.waitForSelector("#modal-payment", { state: "visible" });
        assert.equal(await page.locator("#modal-payment-skonto").isVisible(), false);
        await shot("5-zahlung-ohne-skonto.png");
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => currentView === "invoices");
        const third = await invoiceByNumber("SK-3");
        assert.deepEqual(["skonto_percent" in third, third.status, third.paid_at], [false, "paid", await page.evaluate(() => localToday())]);

        // A wrong day is corrected later; the deducted Skonto and the rest of the invoice stay.
        for (const [number, id] of [["SK-1", saved.id], ["SK-3", third.id]]) {
            const before = await invoiceByNumber(number);
            await page.evaluate((invoiceId) => changePaymentDate(invoiceId), id);
            assert.equal(await page.inputValue("#modal-payment-date"), before.paid_at);
            assert.equal(await page.locator("#modal-payment-skonto").isVisible(), false);
            await page.fill("#modal-payment-date", "2026-12-28");
            await shot(`6-datum-${number}.png`);
            await page.click("#modal-payment-save");
            await page.waitForSelector("#modal-payment", { state: "hidden" });
            const after = await invoiceByNumber(number);
            assert.deepEqual(after, { ...before, paid_at: "2026-12-28", updated_at: after.updated_at });
        }
        assert.match(plain(await page.locator("#list-results").innerText()), /am 28\.12\.2026/);
        await shot("7-liste.png");

        // Quick entry fills both fields. No model is reachable, so the built-in parser answers.
        await page.evaluate(async () => {
            await window.rechly.saveAiSettings({ ...currentStore.aiSettings, active_provider: "ollama", ollama_host: "http://127.0.0.1:9" });
            createNewInvoice();
        });
        await page.fill("#ai-quick-text", "10 Std. Beratung à 120€; 14 Tage 2 % Skonto, 30 Tage netto");
        await page.click("#ai-quick-btn");
        await page.waitForFunction(() => document.getElementById("inv-skonto-percent").value === "2");
        assert.equal(await page.inputValue("#inv-skonto-days"), "14");
        assert.match(await hint(), /So steht es auf der Rechnung: 2 % Skonto/);

        assert.deepEqual(errors, []);
        console.log("PASS: Skonto entered, checked, printed, paid with and without it, and taken over by the quick entry.");
    } finally {
        await app.close();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
