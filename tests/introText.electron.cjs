// Run after npm run build. RECHLY_HEADLESS=1 supports Linux CI without X11.
const { _electron } = require(process.env.RECHLY_PLAYWRIGHT_PATH || "playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const root = path.resolve(__dirname, "..");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-intro-"));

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

        // 1. Legacy invoice (no intro_text set) renders default German salutation
        const legacyId = await page.evaluate(async () => {
            await window.rechly.saveCompany({
                ...(await window.rechly.getCompany()),
                invoice_template: "classic",
            });
            const inv = await window.rechly.createInvoice({
                invoice_number: "RE-INTRO-LEGACY",
                client_id: "client-sample-1",
                issue_date: "2026-12-04",
                due_date: "2026-12-18",
                status: "draft", // drafts stay editable (issued invoices are locked)
                items: [{ description: "Leistung", quantity: 1, price: 100, tax_rate_percent: 19 }],
            });
            currentStore = await window.rechly.getStore();
            await previewDocument("invoice", inv.id);
            return inv.id;
        });
        const legacyText = await page.locator("#print-sheet-content").innerText();
        assert.match(legacyText, /Sehr geehrte Damen und Herren, wir bedanken uns/);
        assert.equal(await page.locator("#print-sheet-content .classic-intro-text").count(), 1);

        // 2. Empty intro_text removes salutation & paragraph completely
        await page.evaluate(async (id) => {
            await window.rechly.updateInvoice(id, { intro_text: "" });
            currentStore = await window.rechly.getStore();
            await previewDocument("invoice", id);
        }, legacyId);
        const emptyText = await page.locator("#print-sheet-content").innerText();
        assert.doesNotMatch(emptyText, /Sehr geehrte Damen und Herren/);
        assert.equal(await page.locator("#print-sheet-content .classic-intro-text").count(), 0);

        // 3. Escaping test across ALL THREE templates with <b>x</b> / " / & in every field
        const xssPayload = '<b>x</b> & "test"';
        const xssIds = await page.evaluate(async (payload) => {
            await window.rechly.saveCompany({
                ...(await window.rechly.getCompany()),
                name: `Firma ${payload}`,
                legal_form: `GmbH ${payload}`,
                address_line1: `Str. ${payload}`,
                bank_name: `Bank ${payload}`,
                intro_text_invoice: `Zeile 1 ${payload}\nZeile 2 <script>window.__xss=1</script>`,
            });
            const client = await window.rechly.createClient({
                name: `Kunde ${payload}`,
                contact_person: `Person ${payload}`,
                address_line1: `Kundenstr. ${payload}`,
                postal_code: "10115",
                city: "Berlin",
                leitweg_id: `LW-${payload}`,
            });
            const inv = await window.rechly.createInvoice({
                invoice_number: `RE-${payload}`,
                client_id: client.id,
                issue_date: "2026-12-04",
                due_date: "2026-12-18",
                status: "sent",
                payment_terms: `Zahlbar ${payload}`,
                purchase_order_ref: `PO-${payload}`,
                project_ref: `PRJ-${payload}`,
                contract_ref: `CTR-${payload}`,
                buyer_reference: `AZ-${payload}`,
                items: [{ description: `Pos ${payload}`, quantity: 1, unit_of_measure: `Stk ${payload}`, price: 50, tax_rate_percent: 19 }],
            });
            currentStore = await window.rechly.getStore();
            return { invId: inv.id };
        }, xssPayload);

        for (const tpl of ["classic", "modern", "minimal"]) {
            await page.evaluate(async ({ invId, tpl }) => {
                currentStore.company.invoice_template = tpl;
                await window.rechly.saveCompany(currentStore.company);
                await previewDocument("invoice", invId);
            }, { invId: xssIds.invId, tpl });

            const text = await page.locator("#print-sheet-content").innerText();
            assert.ok(text.includes(`Firma ${xssPayload}`), `${tpl}: company name escaped`);
            assert.ok(text.includes(`Kunde ${xssPayload}`), `${tpl}: client name escaped`);
            assert.ok(text.includes(`RE-${xssPayload}`), `${tpl}: invoice number escaped`);
            assert.ok(text.includes(`Zahlbar ${xssPayload}`), `${tpl}: payment terms escaped`);
            assert.ok(text.includes(`PO-${xssPayload}`), `${tpl}: purchase_order_ref escaped`);
            assert.ok(text.includes(`PRJ-${xssPayload}`), `${tpl}: project_ref escaped`);
            assert.ok(text.includes(`CTR-${xssPayload}`), `${tpl}: contract_ref escaped`);
            assert.ok(text.includes(`AZ-${xssPayload}`), `${tpl}: buyer_reference escaped`);
            assert.ok(text.includes(`Stk ${xssPayload}`), `${tpl}: unit escaped`);
            if (tpl === "classic") {
                assert.ok(text.includes(`Zeile 1 ${xssPayload}`), "classic: custom intro escaped");
                assert.ok(text.includes("Zeile 2 <script>window.__xss=1</script>"), "classic: script literal");
                assert.equal(await page.locator("#print-sheet-content .classic-intro-text br").count(), 1);
            }
            // Verify NO injected <b>x</b> node or script execution
            const injectedB = await page.evaluate(() => {
                const bs = [...document.querySelectorAll("#print-sheet-content b")];
                return bs.filter((el) => el.textContent === "x").length;
            });
            assert.equal(injectedB, 0, `${tpl}: no raw <b>x</b> HTML injected`);
            assert.equal(await page.evaluate(() => window.__xss), undefined);
        }

        // 4. GLN plain display across all 3 templates (no "0088" or "BT-" technical prefixes)
        const glnInvId = await page.evaluate(async () => {
            await window.rechly.saveCompany({
                ...(await window.rechly.getCompany()),
                seller_identifier: { value: "4006381333931", scheme: "0088" },
            });
            const glnClient = await window.rechly.createClient({
                name: "GLN Kunde GmbH",
                address_line1: "Marktplatz 1",
                postal_code: "20095",
                city: "Hamburg",
                buyer_identifier: { value: "4012345000009", scheme: "0088" },
            });
            const glnInv = await window.rechly.createInvoice({
                invoice_number: "RE-GLN-PREVIEW",
                client_id: glnClient.id,
                issue_date: "2026-12-04",
                due_date: "2026-12-18",
                status: "sent",
                e_invoice: {
                    delivery: {
                        name: "Filiale Nord",
                        street: "Hafenstraße 9",
                        postal_code: "20095",
                        city: "Hamburg",
                        country: "DE",
                        identifier: { value: "0012345678905", scheme: "0088" },
                    },
                },
                items: [{ description: "Lieferung", quantity: 1, price: 100, tax_rate_percent: 19 }],
            });
            currentStore = await window.rechly.getStore();
            return glnInv.id;
        });
        for (const tpl of ["classic", "modern", "minimal"]) {
            await page.evaluate(async ({ id, tpl }) => {
                currentStore.company.invoice_template = tpl;
                await window.rechly.saveCompany(currentStore.company);
                await previewDocument("invoice", id);
            }, { id: glnInvId, tpl });
            const glnText = await page.locator("#print-sheet-content").innerText();
            assert.ok(glnText.includes("GLN: 4006381333931"), `${tpl}: shows plain seller GLN`);
            assert.ok(glnText.includes("GLN: 4012345000009"), `${tpl}: shows plain buyer GLN`);
            assert.ok(glnText.includes("Filiale Nord") && glnText.includes("GLN: 0012345678905"), `${tpl}: shows plain delivery GLN`);
            assert.doesNotMatch(glnText, /\b0088\b|BT-29|BT-46|BT-71/, `${tpl}: must not show 0088 or BT-xx codes`);
        }

        // 5. Offer with intro_text: "" and Settings Ich-Variante preset
        await page.evaluate(async () => {
            closePrintModal();
            settingsTab = "design";
            showView("settings");
        });
        await page.click("#set-intro-invoice-ich");
        const ichVal = await page.locator("#set-intro-invoice").inputValue();
        assert.match(ichVal, /ich bedanke mich für Ihren Auftrag/);
        await page.evaluate(() => setSettingsTextKind("offer"));
        await page.click("#set-intro-offer-none");
        assert.equal(await page.locator("#set-intro-offer").inputValue(), "");

        const offerId = await page.evaluate(async () => {
            await saveSettings();
            currentStore = await window.rechly.getStore();
            const off = await window.rechly.createOffer({
                offer_number: "AN-INTRO-1",
                client_id: "client-sample-1",
                issue_date: "2026-12-04",
                valid_until: "2027-01-03",
                status: "draft",
                items: [{ description: "Angebotsposten", quantity: 1, price: 80, tax_rate_percent: 19 }],
                subtotal: 80,
                total_vat: 15.2,
                total_gross: 95.2,
                intro_text: "",
            });
            currentStore = await window.rechly.getStore();
            currentStore.company.invoice_template = "classic";
            await previewDocument("offer", off.id);
            return off.id;
        });
        assert.ok(offerId);
        const offerText = await page.locator("#print-sheet-content").innerText();
        assert.doesNotMatch(offerText, /Sehr geehrte Damen und Herren/);
        assert.equal(await page.locator("#print-sheet-content .classic-intro-text").count(), 0);

        assert.deepEqual(errors, []);
        console.log("PASS: A1 intro text customization & HTML escaping across all 3 templates.");
    } finally {
        await app.close();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
