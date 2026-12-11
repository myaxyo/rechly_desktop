// A6: company name and logo are top-aligned; the DIN 5008 reference block wraps cleanly.
// Run after npm run build. RECHLY_HEADLESS=1 supports Linux CI without X11.
const { _electron } = require(process.env.RECHLY_PLAYWRIGHT_PATH || "playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const root = path.resolve(__dirname, "..");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-sender-header-"));
const TALL_LOGO =
    "data:image/svg+xml;base64," +
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="#2563eb"/></svg>').toString("base64");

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

        const id = await page.evaluate(async (logo) => {
            await window.rechly.saveCompany({ ...(await window.rechly.getCompany()), name: "Beispiel GmbH", legal_form: "GmbH", logo_base64: logo, logo_size: "large" });
            const invoice = await window.rechly.createInvoice({
                invoice_number: "RE-HEAD-1", client_id: "client-sample-1", issue_date: "2026-12-04", due_date: "2026-12-18", status: "sent",
                project_ref: "Neubau Mehrfamilienhaus Beispielstraße 12–14, Bauabschnitt 3, Gewerk Elektro",
                purchase_order_ref: "PO-2026-000123",
                items: [{ description: "Beratung", quantity: 1, price: 250, tax_rate_percent: 19 }],
            });
            currentStore = await window.rechly.getStore();
            return invoice.id;
        }, TALL_LOGO);

        for (const template of ["classic", "modern"]) {
            await page.evaluate(async ({ id, template }) => {
                currentStore.company.invoice_template = template;
                await window.rechly.saveCompany(currentStore.company);
                await previewDocument("invoice", id);
            }, { id, template });
            await page.locator("#print-sheet-content .template-company-logo").waitFor();
            const g = await page.evaluate(() => {
                const sheet = document.querySelector("#print-sheet-content");
                const logo = sheet.querySelector(".template-company-logo").getBoundingClientRect();
                const name = sheet.querySelector(".template-company-name").getBoundingClientRect();
                return { logoTop: logo.top, nameTop: name.top, logoHeight: logo.height, nameHeight: name.height };
            });
            assert.ok(g.logoHeight > g.nameHeight, `${template}: test logo is taller than the name`);
            assert.ok(Math.abs(g.logoTop - g.nameTop) <= 2, `${template}: name (${g.nameTop}) and logo (${g.logoTop}) are top-aligned`);
            const header = await page.evaluate(() => document.querySelector("#print-sheet-content .template-company-subline")?.innerText || "");
            assert.doesNotMatch(header, /GmbH/, `${template}: legal form not repeated under "Beispiel GmbH"`);
        }

        await page.evaluate(async (id) => {
            currentStore.company.invoice_template = "classic";
            await window.rechly.saveCompany(currentStore.company);
            await previewDocument("invoice", id);
        }, id);
        const ref = await page.evaluate(() => {
            const block = document.querySelector(".din5008-info-block");
            const rows = [...block.querySelectorAll("tr")];
            const labelWidths = rows.map((tr) => Math.round(tr.cells[0].getBoundingClientRect().width));
            const projectRow = rows.find((tr) => tr.cells[0].innerText.startsWith("Projekt"));
            const label = projectRow.cells[0].getBoundingClientRect();
            const value = projectRow.cells[1].getBoundingClientRect();
            const lineHeight = parseFloat(getComputedStyle(projectRow.cells[1]).lineHeight) || 12;
            return {
                labelWidths,
                valueLeft: value.left,
                labelRight: label.right,
                valueHeight: value.height,
                lineHeight,
                overflow: block.scrollWidth - block.clientWidth,
            };
        });
        assert.equal(new Set(ref.labelWidths).size, 1, `fixed label column (${ref.labelWidths})`);
        assert.ok(ref.valueLeft >= ref.labelRight - 0.5, "value column starts right of the label column");
        assert.ok(ref.valueHeight > ref.lineHeight * 1.5, "long project reference wraps under itself");
        assert.ok(ref.overflow <= 0, "reference block does not overflow");
        assert.deepEqual(errors, []);
        console.log("PASS: A6 legal form shown once, name/logo top-aligned (classic, modern), reference block wraps in a fixed label column.");
    } finally {
        await app.close();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
