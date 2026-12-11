// A8: product description on invoice/offer lines. Run after npm run build.
// RECHLY_HEADLESS=1 supports Linux CI without X11.
const { _electron } = require(process.env.RECHLY_PLAYWRIGHT_PATH || "playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const root = path.resolve(__dirname, "..");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-item-desc-"));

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

        const productIds = await page.evaluate(async () => {
            const withDesc = await window.rechly.createProduct({ name: "Akkuschrauber", description: "EAN 4006381333931\nTeile-Nr. <A-17>", price: 99, tax_rate_percent: 19, unit_of_measure: "Stück" });
            const withoutDesc = await window.rechly.createProduct({ name: "Bit-Satz", description: "", price: 10, tax_rate_percent: 19, unit_of_measure: "Stück" });
            currentStore = await window.rechly.getStore();
            return { withDesc: withDesc.id, withoutDesc: withoutDesc.id };
        });

        for (const docType of ["invoice", "offer"]) {
            await page.evaluate((type) => (type === "offer" ? createNewOffer() : createNewInvoice()), docType);
            await page.waitForSelector("#inv-items-body tr");
            await page.evaluate(({ withDesc, withoutDesc }) => {
                addProductItem(withDesc);
                addProductItem(withoutDesc);
            }, productIds);
            const rows = await page.evaluate(() => [...document.querySelectorAll("#inv-items-body tr")].map((tr) => ({
                name: tr.querySelector(".item-desc").value,
                desc: tr.querySelector(".item-long-desc").value,
            })));
            assert.deepEqual(rows, [
                { name: "Akkuschrauber", desc: "EAN 4006381333931\nTeile-Nr. <A-17>" },
                { name: "Bit-Satz", desc: "" },
            ], `${docType}: example row replaced, product description carried as editable second text`);
            await page.evaluate(() => {
                const area = document.querySelector("#inv-items-body tr .item-long-desc");
                area.value += "\nFarbe: blau";
                document.getElementById("inv-client").value = "client-sample-1";
            });
            await page.click("#save-document");
            await page.waitForFunction((view) => currentView === view, docType === "offer" ? "offers" : "invoices");
        }

        const saved = await page.evaluate(async () => {
            const store = await window.rechly.getStore();
            const inv = store.invoices.find((i) => i.items?.some((it) => it.description === "Akkuschrauber"));
            const offer = store.offers.find((o) => o.items?.some((it) => it.description === "Akkuschrauber"));
            const converted = await window.rechly.convertOffer(offer.id);
            currentStore = await window.rechly.getStore();
            return { inv, offer, converted };
        });
        const expected = "EAN 4006381333931\nTeile-Nr. <A-17>\nFarbe: blau";
        assert.equal(saved.inv.items[0].long_description, expected);
        assert.equal("long_description" in saved.inv.items[1], false);
        assert.equal(saved.offer.items[0].long_description, expected);
        assert.equal(saved.converted.items[0].long_description, expected, "offer → invoice keeps the description");

        for (const tpl of ["classic", "modern", "minimal"]) {
            for (const [kind, id] of [["invoice", saved.inv.id], ["offer", saved.offer.id]]) {
                await page.evaluate(async ({ kind, id, tpl }) => {
                    currentStore.company.invoice_template = tpl;
                    await window.rechly.saveCompany(currentStore.company);
                    await previewDocument(kind, id);
                }, { kind, id, tpl });
                const desc = page.locator("#print-sheet-content .item-long-description").first();
                assert.equal(await desc.innerText(), expected, `${tpl}/${kind}: line breaks kept and text escaped`);
                const weight = await page.locator("#print-sheet-content .item-name").first().evaluate((el) => Number(getComputedStyle(el).fontWeight));
                assert.ok(weight >= 600, `${tpl}/${kind}: item name is bold`);
            }
        }
        assert.deepEqual(errors, []);
        console.log("PASS: A8 product description carried to invoice/offer lines, editable, saved, converted and printed in 3 templates.");
    } finally {
        await app.close();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
