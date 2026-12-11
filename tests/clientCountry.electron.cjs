// A7: client country select in the create/edit modal. Run after npm run build.
// RECHLY_HEADLESS=1 supports Linux CI without X11.
const { _electron } = require(process.env.RECHLY_PLAYWRIGHT_PATH || "playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const root = path.resolve(__dirname, "..");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-client-country-"));

(async () => {
    const app = await _electron.launch({
        executablePath: require("electron"),
        args: [root, "--no-sandbox", "--disable-gpu", "--user-data-dir=" + profile, ...(process.env.RECHLY_HEADLESS === "1" ? ["--ozone-platform=headless"] : [])],
    });
    try {
        const page = await app.firstWindow();
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.waitForFunction(() => window.rechly);
        await page.evaluate(() => window.rechly.completeOnboarding({ cloud_ai_opt_in: false, remove_sample_data: false }));
        await page.reload();
        await page.waitForSelector(".business-hero");
        await page.evaluate(() => showView("clients"));

        // New client: DE preselected, choose CH.
        await page.evaluate(() => showNewClientModal());
        assert.equal(await page.locator("#modal-client-country").inputValue(), "DE");
        assert.equal(await page.locator("#modal-client-country option:checked").innerText(), "Deutschland (DE)");
        await page.fill("#modal-client-name", "Beispiel AG");
        await page.fill("#modal-client-address", "Beispielgasse 3");
        await page.fill("#modal-client-plz", "6300");
        await page.fill("#modal-client-city", "Zug");
        await page.selectOption("#modal-client-country", "CH");
        await page.evaluate(() => submitModalClient());
        await page.waitForFunction(() => document.getElementById("modal-client").style.display !== "flex");
        const saved = await page.evaluate(async () => (await window.rechly.getStore()).clients.find((c) => c.name === "Beispiel AG"));
        assert.equal(saved.country, "CH");

        // Edit shows the stored country; a legacy client without a country shows DE.
        await page.evaluate((id) => editClient(id), saved.id);
        assert.equal(await page.locator("#modal-client-country").inputValue(), "CH");
        await page.evaluate(() => closeModal("modal-client"));
        await page.evaluate(async () => {
            currentStore = await window.rechly.getStore();
            delete currentStore.clients.find((c) => c.id === "client-sample-1").country;
            editClient("client-sample-1");
        });
        assert.equal(await page.locator("#modal-client-country").inputValue(), "DE");
        await page.evaluate(() => closeModal("modal-client"));

        // Main process rejects invalid codes.
        const rejected = await page.evaluate(async () => {
            try { await window.rechly.createClient({ name: "Ungültig", country: "XX" }); return false; } catch { return true; }
        });
        assert.equal(rejected, true, "invalid country codes are rejected");
        assert.deepEqual(errors, []);
        console.log("PASS: A7 client country select (DE default, CH stored, legacy = DE, invalid rejected).");
    } finally {
        await app.close();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
