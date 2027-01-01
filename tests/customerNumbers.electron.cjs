// Customer numbers: number range in the settings, client form, list, printed document. Run after npm run build.
// RECHLY_HEADLESS=1 supports Linux CI without X11; RECHLY_SHOTS=<folder> saves pictures.
const { _electron } = require(process.env.RECHLY_PLAYWRIGHT_PATH || "playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const root = path.resolve(__dirname, "..");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-customer-numbers-"));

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
            await page.waitForTimeout(400);
            await page.screenshot({ path: path.join(process.env.RECHLY_SHOTS, name) });
        };
        const clients = () => page.evaluate(async () => Object.fromEntries((await window.rechly.getStore()).clients.map((c) => [c.name, c.customer_number])));
        const openNewClient = async (name) => {
            await page.evaluate(() => { showView("clients"); showNewClientModal(); });
            await page.fill("#modal-client-name", name);
        };
        const save = async () => {
            await page.evaluate(() => submitModalClient());
            await page.waitForSelector("#modal-client", { state: "hidden" });
        };
        await page.waitForFunction(() => window.rechly);
        await page.evaluate(() => window.rechly.completeOnboarding({ cloud_ai_opt_in: false, remove_sample_data: false }));
        await page.reload();
        await page.waitForSelector(".business-hero");
        const [sample] = Object.keys(await clients());

        // Without a format nothing is suggested.
        await openNewClient("Beispiel Eins");
        await page.waitForTimeout(200);
        assert.equal(await page.inputValue("#modal-client-number"), "");
        await save();

        // Number range in the settings.
        await page.evaluate(() => { showView("settings"); selectSettingsTab("design"); });
        assert.match(await page.locator("#settings-customer-preview").innerText(), /ausgeschaltet/);
        await page.fill("#set-customer-pattern", "K-{####}");
        await page.fill("#set-next-customer-num", "1000");
        assert.match(await page.locator("#settings-customer-preview").innerText(), /K-1000/);
        await page.locator("#set-customer-pattern").scrollIntoViewIfNeeded();
        await shot("1-einstellungen.png");
        await page.click("button[onclick=\"assignCustomerNumbers()\"]");
        assert.deepEqual(Object.values(await clients()).filter(Boolean), [], "unsaved settings number nobody");
        await page.click("button[onclick=\"saveSettings()\"]");
        await page.waitForFunction(() => currentStore.company.customer_number_pattern === "K-{####}");
        assert.deepEqual(Object.values(await clients()).filter(Boolean), [], "saving the format numbers nobody");

        // New client: suggested number, own number, number that is taken.
        await openNewClient("Beispiel Zwei");
        await page.waitForFunction(() => document.getElementById("modal-client-number").value === "K-1000");
        await shot("2-kunde.png");
        await save();
        await openNewClient("Beispiel Drei");
        await page.waitForFunction(() => document.getElementById("modal-client-number").value === "K-1001");
        await page.fill("#modal-client-number", "k-1000");
        await page.evaluate(() => submitModalClient());
        await page.waitForFunction(() => /gehört bereits zu Beispiel Zwei/.test(document.getElementById("toast").innerText));
        assert.equal(await page.locator("#modal-client").isVisible(), true);
        await page.fill("#modal-client-number", "VIP/7");
        await save();

        // Existing clients get a number on request only; given numbers stay.
        await page.evaluate(() => { showView("settings"); selectSettingsTab("design"); });
        await page.click("button[onclick=\"assignCustomerNumbers()\"]");
        await page.waitForFunction(() => /2 Kundennummern vergeben/.test(document.getElementById("toast").innerText));
        assert.deepEqual(await clients(), { [sample]: "K-1001", "Beispiel Eins": "K-1002", "Beispiel Zwei": "K-1000", "Beispiel Drei": "VIP/7" });

        // List search and printed document.
        await page.evaluate(() => showView("clients"));
        await shot("3-liste.png");
        await page.evaluate(() => previewInvoice(currentStore.invoices[0].id));
        assert.match(await page.locator("#print-sheet-content").innerText(), /Kundennummer:\s+K-1001/);
        await shot("4-rechnung.png");

        assert.deepEqual(errors, []);
        console.log("PASS: customer number range, suggestion, own and taken numbers, numbering on request, list and print.");
    } finally {
        await app.close();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
