// Run after npm run build. RECHLY_HEADLESS=1 supports Linux CI without X11.
const { _electron } = require(process.env.RECHLY_PLAYWRIGHT_PATH || "playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const root = path.resolve(__dirname, "..");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-discount-"));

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
        await page.waitForFunction(() => window.rechly);
        await page.evaluate(() =>
            window.rechly.completeOnboarding({ cloud_ai_opt_in: false, remove_sample_data: false }),
        );
        await page.reload();
        await page.waitForSelector(".business-hero");

        // Open new invoice view and add a 100 EUR line + Rabattposition -10 EUR
        await page.evaluate(() => createNewInvoice());
        await page.waitForSelector("#add-discount-row-btn");

        await page.evaluate(() => {
            const row = document.querySelector("#inv-items-body tr");
            row.querySelector(".item-desc").value = "Beratung";
            row.querySelector(".item-qty").value = "1";
            row.querySelector(".item-price").value = "100";
            row.querySelector(".item-vat").value = "19";
            calculateTotals();
        });

        await page.click("#add-discount-row-btn");
        await page.evaluate(() => {
            const rows = document.querySelectorAll("#inv-items-body tr");
            const discountRow = rows[rows.length - 1];
            discountRow.querySelector(".item-price").value = "-10,00";
            calculateTotals();
        });

        const totalsText = await page.locator("#inv-totals-display").innerText();
        assert.match(totalsText, /90,00/);
        assert.match(totalsText, /17,10/);
        assert.match(totalsText, /107,10/);

        // Save invoice and verify preview across all 3 templates
        await page.click("#save-document");
        await page.waitForSelector(".table-scroll");

        const savedInv = await page.evaluate(async () => {
            const store = await window.rechly.getStore();
            return store.invoices.find((i) => i.items?.some((it) => it.is_discount));
        });
        assert.ok(savedInv, "Discount invoice must be persisted");
        assert.equal(savedInv.subtotal, 90);
        assert.equal(savedInv.total_vat, 17.1);
        assert.equal(savedInv.total_gross, 107.1);

        for (const tpl of ["classic", "modern", "minimal"]) {
            await page.evaluate(async ({ id, tpl }) => {
                currentStore.company.invoice_template = tpl;
                await window.rechly.saveCompany(currentStore.company);
                await previewDocument("invoice", id);
            }, { id: savedInv.id, tpl });
            const previewText = await page.locator("#print-sheet-content").innerText();
            assert.match(previewText, /Rabatt/, `${tpl}: shows Rabatt`);
            assert.match(previewText, /−10,00\s€/, `${tpl}: formats negative discount cleanly (de-DE)`);
            assert.match(previewText, /107,10\s€/, `${tpl}: shows gross 107,10 (de-DE)`);
            assert.doesNotMatch(previewText, /NaN|-0[.,]00|−0,00/, `${tpl}: no NaN or -0,00`);
        }

        // Verify offer with discount line converts to invoice preserving discount
        const convertedGross = await page.evaluate(async () => {
            const offer = await window.rechly.createOffer({
                offer_number: "AN-DISC-1",
                client_id: "client-sample-1",
                issue_date: "2026-12-04",
                valid_until: "2027-01-03",
                status: "draft",
                items: [
                    { description: "Übersetzung", quantity: 1, unit_of_measure: "Pauschal", price: 100, tax_rate_percent: 19 },
                    { description: "Rabatt", quantity: 1, unit_of_measure: "Pauschal", price: -10, tax_rate_percent: 19, is_discount: true },
                ],
            });
            const inv = await window.rechly.convertOffer(offer.id);
            return { offerGross: offer.total_gross, invGross: inv.total_gross, hasDiscount: inv.items.some((i) => i.is_discount) };
        });
        assert.deepEqual(convertedGross, { offerGross: 107.1, invGross: 107.1, hasDiscount: true });

        assert.deepEqual(errors, []);
        console.log("PASS: A2 discount lines UI, totals, 3 templates, and offer conversion.");
    } finally {
        await app.close();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
