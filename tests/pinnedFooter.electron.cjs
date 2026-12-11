// A5: Modern and Minimal footers are pinned to the page bottom (preview, print and PDF export),
// on every page, and never overlap items or totals. Run after npm run build.
// RECHLY_HEADLESS=1 supports Linux CI without X11. Uses pdftotext (poppler) for PDF geometry when installed.
const { _electron } = require(process.env.RECHLY_PLAYWRIGHT_PATH || "playwright-core");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { PDFDocument } = require("pdf-lib");

const root = path.resolve(__dirname, "..");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-pinned-footer-"));
const ptToMm = 25.4 / 72;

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
        await page.evaluate(() => window.rechly.completeOnboarding({ cloud_ai_opt_in: false, remove_sample_data: false }));
        await page.reload();
        await page.waitForSelector(".business-hero");

        const ids = await page.evaluate(async () => {
            await window.rechly.saveCompany({
                ...(await window.rechly.getCompany()),
                name: "Muster Fußzeilen GmbH",
                website: "www.fusszeilentest.example",
                fax: "+49 30 7654321",
                bank2_name: "Zweitbank",
                bank2_iban: "DE02120300000000202051",
                bank2_bic: "BYLADEM1001",
            });
            const one = await window.rechly.createInvoice({
                invoice_number: "RE-PIN-1", client_id: "client-sample-1", issue_date: "2026-12-04", due_date: "2026-12-18", status: "sent",
                items: [{ description: "Einzelposition", quantity: 1, price: 250, tax_rate_percent: 19 }],
            });
            const many = await window.rechly.createInvoice({
                invoice_number: "RE-PIN-N", client_id: "client-sample-1", issue_date: "2026-12-04", due_date: "2026-12-18", status: "sent",
                items: Array.from({ length: 42 }, (_, i) => ({ description: `Fertigungsposition Nr. ${i + 1}`, quantity: 1, unit_of_measure: "Stück", price: 25, tax_rate_percent: 19 })),
            });
            currentStore = await window.rechly.getStore();
            return { one: one.id, many: many.id };
        });

        const pdfPaths = [];
        await app.evaluate(({ dialog, shell }, directory) => {
            let call = 0;
            dialog.showSaveDialog = async () => ({ canceled: false, filePath: `${directory}/pinned-${++call}.pdf` });
            shell.showItemInFolder = () => {};
        }, profile);

        const hasPdftotext = spawnSync("which", ["pdftotext"], { encoding: "utf8" }).status === 0;
        const summary = [];
        for (const template of ["modern", "minimal"]) {
            for (const [label, id] of [["1 item", ids.one], ["42 items", ids.many]]) {
                await page.evaluate(async ({ template, id }) => {
                    currentStore.company.invoice_template = template;
                    await window.rechly.saveCompany(currentStore.company);
                    await previewDocument("invoice", id);
                }, { template, id });

                // Screen preview: footer sits at the bottom of the page box, below all content.
                const geom = await page.evaluate(() => {
                    const doc = document.querySelector("#print-sheet-content .pinned-footer-document");
                    const footer = doc.querySelector(".pinned-footer");
                    const frame = doc.querySelector(".pinned-page-frame tbody");
                    const d = doc.getBoundingClientRect();
                    const f = footer.getBoundingClientRect();
                    const c = frame.getBoundingClientRect();
                    return { docBottom: d.bottom, footerBottom: f.bottom, footerTop: f.top, contentBottom: c.bottom, docHeight: d.height, docWidth: d.width };
                });
                assert.ok(Math.abs(geom.docBottom - geom.footerBottom) <= 12, `${template}/${label}: footer pinned to the bottom of the preview page`);
                assert.ok(geom.contentBottom <= geom.footerTop + 0.5, `${template}/${label}: footer never overlaps content in the preview`);
                if (label === "1 item") assert.ok(geom.docHeight > geom.docWidth * 1.3, `${template}: preview keeps a full A4 page height for short invoices`);

                const result = await page.evaluate((id) => window.rechly.exportPdf(id), id);
                assert.equal(result.success, true);
                const pdfPath = result.filePath;
                pdfPaths.push(pdfPath);
                const pdf = await PDFDocument.load(fs.readFileSync(pdfPath));
                const pageCount = pdf.getPageCount();
                if (label === "1 item") assert.equal(pageCount, 1, `${template}: one item fits on one page`);
                else assert.ok(pageCount >= 2, `${template}: 42 items span several pages (got ${pageCount})`);

                if (hasPdftotext) {
                    const bbox = spawnSync("pdftotext", ["-bbox-layout", pdfPath, "-"], { encoding: "utf8" }).stdout;
                    const pages = bbox.split("<page ").slice(1);
                    assert.equal(pages.length, pageCount);
                    pages.forEach((pageXml, index) => {
                        const footerWords = [...pageXml.matchAll(/<word xMin="[\d.]+" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">www\.fusszeilentest\.example<\/word>/g)];
                        assert.equal(footerWords.length, 1, `${template}/${label}: footer on page ${index + 1}`);
                        const footerTop = parseFloat(footerWords[0][1]) * ptToMm;
                        const footerBottom = parseFloat(footerWords[0][2]) * ptToMm;
                        assert.ok(footerTop >= 250 && footerBottom <= 285, `${template}/${label}: page ${index + 1} footer line at ${footerTop.toFixed(1)}..${footerBottom.toFixed(1)}mm must be pinned near the page bottom`);
                        // The first footer row (company name) is the top of the footer block.
                        const nameTops = [...pageXml.matchAll(/<word xMin="[\d.]+" yMin="([\d.]+)" xMax="[\d.]+" yMax="[\d.]+">Fußzeilen<\/word>/g)]
                            .map((m) => parseFloat(m[1]) * ptToMm)
                            .filter((y) => y > 150);
                        const footerBlockTop = Math.min(footerTop, ...nameTops);
                        const contentBottoms = [...pageXml.matchAll(/<word xMin="[\d.]+" yMin="[\d.]+" xMax="[\d.]+" yMax="([\d.]+)">(?:Fertigungsposition|Einzelposition|Gesamtbetrag|Gesamt|Netto|Bank:)<\/word>/g)]
                            .map((m) => parseFloat(m[1]) * ptToMm);
                        for (const bottom of contentBottoms) {
                            assert.ok(bottom < footerBlockTop - 1, `${template}/${label}: page ${index + 1} content ending at ${bottom.toFixed(1)}mm must not overlap the footer starting at ${footerBlockTop.toFixed(1)}mm`);
                        }
                    });
                }
                summary.push(`${template}/${label}: ${pageCount}p`);
            }
        }
        assert.deepEqual(errors, []);
        console.log(`PASS: A5 Modern/Minimal footer pinned to the page bottom (${summary.join(", ")})${hasPdftotext ? " incl. PDF geometry" : " (pdftotext not installed: PDF geometry skipped)"}. Artifacts: ${profile}`);
    } finally {
        await app.close();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
