// Run after npm run build. RECHLY_HEADLESS=1 supports Linux CI without X11.
const { _electron } = require(process.env.RECHLY_PLAYWRIGHT_PATH || "playwright-core");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { PDFDocument } = require("pdf-lib");

const root = path.resolve(__dirname, "..");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "rechly-din5008-"));

// Generate a 200x200 solid blue PNG data URL (so logo height scales cleanly with max-height)
const SVG_LOGO =
    "data:image/svg+xml;base64," +
    Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="#2563eb"/></svg>',
    ).toString("base64");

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

        const longCompanyName = "Modell- und Musterbau Hauschild Präzisionstechnik Inh. Jens Hauschild";
        const { onePageId, multiPageId } = await page.evaluate(async ({ svgLogo, longName }) => {
            await window.rechly.saveCompany({
                ...(await window.rechly.getCompany()),
                name: longName,
                address_line1: "Industriegebiet Nordweststraße 128a",
                postal_code: "01234",
                city: "Dresden-Klotzsche",
                invoice_template: "classic",
                logo_base64: svgLogo,
                logo_size: "medium",
            });
            const client = await window.rechly.createClient({
                name: "Empfänger Präzisionsbau GmbH",
                contact_person: "Frau Dr. Erika Muster",
                address_line1: "Bahnhofstraße 77",
                postal_code: "80335",
                city: "München",
                country: "AT",
            });
            const onePage = await window.rechly.createInvoice({
                invoice_number: "RE-DIN-1P",
                client_id: client.id,
                issue_date: "2026-12-04",
                due_date: "2026-12-18",
                status: "sent",
                items: [{ description: "Musterbau Prototyp A", quantity: 1, price: 250, tax_rate_percent: 19 }],
            });
            const manyItems = Array.from({ length: 42 }, (_, idx) => ({
                description: `Fertigungsposition Nr. ${idx + 1} – Frästeil Aluminium EN AW-7075`,
                quantity: 1,
                unit_of_measure: "Stück",
                price: 25,
                tax_rate_percent: 19,
            }));
            const multiPage = await window.rechly.createInvoice({
                invoice_number: "RE-DIN-3P",
                client_id: client.id,
                issue_date: "2026-12-04",
                due_date: "2026-12-18",
                status: "sent",
                items: manyItems,
            });
            currentStore = await window.rechly.getStore();
            return { onePageId: onePage.id, multiPageId: multiPage.id };
        }, { svgLogo: SVG_LOGO, longName: longCompanyName });

        // 1. Check DIN 5008 Form B geometry and logo scaling on screen preview
        await page.evaluate(async (id) => {
            await previewDocument("invoice", id);
        }, onePageId);
        await page.locator(".din5008-document .template-company-logo").waitFor();

        const geom = await page.evaluate(() => {
            const doc = document.querySelector(".din5008-document");
            const addr = document.querySelector(".din5008-address-zone");
            const info = document.querySelector(".din5008-info-block");
            const ret = document.querySelector(".din5008-return-address");
            const logo = document.querySelector(".din5008-document .template-company-logo");
            const docRect = doc.getBoundingClientRect();
            const addrRect = addr.getBoundingClientRect();
            const infoRect = info.getBoundingClientRect();
            const logoRect = logo.getBoundingClientRect();
            const pxPerMm = docRect.width / 210;
            const retStyle = window.getComputedStyle(ret);
            return {
                addrTopMm: (addrRect.top - docRect.top) / pxPerMm,
                addrLeftMm: (addrRect.left - docRect.left) / pxPerMm,
                infoLeftMm: (infoRect.left - docRect.left) / pxPerMm,
                logoHeightPx: logoRect.height,
                retTextOverflow: retStyle.textOverflow,
                retWhiteSpace: retStyle.whiteSpace,
                retText: ret.innerText,
                addrText: addr.innerText,
            };
        });

        assert.ok(geom.addrTopMm >= 44 && geom.addrTopMm <= 46, `Address zone top ${geom.addrTopMm.toFixed(2)}mm must be 44..46mm`);
        assert.ok(geom.addrLeftMm >= 20 && geom.addrLeftMm <= 26, `Address zone left ${geom.addrLeftMm.toFixed(2)}mm must be 20..25mm`);
        assert.ok(geom.infoLeftMm >= 123 && geom.infoLeftMm <= 127, `Info block left ${geom.infoLeftMm.toFixed(2)}mm must be ~125mm`);
        assert.ok(geom.logoHeightPx > 52, `Medium logo height ${geom.logoHeightPx}px must exceed 52px`);
        assert.notEqual(geom.retTextOverflow, "ellipsis", "Return address must not truncate with ellipsis");
        assert.equal(geom.retWhiteSpace, "normal", "Return address must wrap");
        assert.ok(geom.retText.includes("Dresden-Klotzsche"), "Full long return address visible");
        assert.ok(geom.addrText.includes("ÖSTERREICH"), "Non-DE country displayed in recipient block (DIN 5008: capitals)");

        // Verify logo scales down for small and up for large
        const heights = {};
        for (const size of ["small", "medium", "large"]) {
            heights[size] = await page.evaluate(async ({ id, size }) => {
                currentStore.company.logo_size = size;
                await window.rechly.saveCompany(currentStore.company);
                await previewDocument("invoice", id);
                const img = document.querySelector(".din5008-document .template-company-logo");
                return img.getBoundingClientRect().height;
            }, { id: onePageId, size });
        }
        assert.ok(heights.small < heights.medium && heights.medium < heights.large, `Logo sizes must scale: ${JSON.stringify(heights)}`);

        // 2. Print 1-page and 3-page PDFs via real Electron printToPDF
        await app.evaluate(({ dialog, shell }, directory) => {
            let call = 0;
            dialog.showSaveDialog = async () => ({
                canceled: false,
                filePath: path.join(directory, `din-${++call}.pdf`),
            });
            shell.showItemInFolder = () => {};
        }, profile);
        // Fix: pass plain filename map since path isn't in main eval scope
        await app.evaluate(({ dialog, shell }, paths) => {
            let idx = 0;
            dialog.showSaveDialog = async () => ({ canceled: false, filePath: paths[idx++] });
            shell.showItemInFolder = () => {};
        }, [path.join(profile, "din-1p.pdf"), path.join(profile, "din-3p.pdf")]);

        await page.evaluate(async (id) => {
            currentStore.company.logo_size = "medium";
            await window.rechly.saveCompany(currentStore.company);
            await previewDocument("invoice", id);
            await window.rechly.exportPdf(id);
        }, onePageId);

        await page.evaluate(async (id) => {
            await previewDocument("invoice", id);
            await window.rechly.exportPdf(id);
        }, multiPageId);

        const pdf1 = await PDFDocument.load(fs.readFileSync(path.join(profile, "din-1p.pdf")));
        const pdf3 = await PDFDocument.load(fs.readFileSync(path.join(profile, "din-3p.pdf")));
        assert.equal(pdf1.getPageCount(), 1, "Single-item invoice should fit on 1 page");
        assert.ok(pdf3.getPageCount() >= 2, `42-item invoice should span multiple pages (got ${pdf3.getPageCount()})`);

        // 3. If pdftotext is installed, check actual printed PDF bounding boxes!
        const hasPdftotext = spawnSync("which", ["pdftotext"], { encoding: "utf8" }).status === 0;
        if (hasPdftotext) {
            const bbox1 = spawnSync("pdftotext", ["-bbox-layout", path.join(profile, "din-1p.pdf"), "-"], { encoding: "utf8" }).stdout;
            const ptToMm = 25.4 / 72;
            // Find the return-address line inside the address window (second occurrence of "Modell-", after the letterhead)
            const senderMatches = [...bbox1.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">Modell-<\/word>/g)];
            assert.ok(senderMatches.length >= 2, "Printed 1-page PDF must contain letterhead and return-address line");
            const addressWindowSender = senderMatches[1];
            const senderLeftMm = parseFloat(addressWindowSender[1]) * ptToMm;
            const senderTopMm = parseFloat(addressWindowSender[2]) * ptToMm;
            assert.ok(senderLeftMm >= 20 && senderLeftMm <= 27, `Printed sender left ${senderLeftMm.toFixed(2)}mm must be ~20-25mm`);
            assert.ok(senderTopMm >= 43.5 && senderTopMm <= 46.5, `Printed sender top ${senderTopMm.toFixed(2)}mm must be 44..46mm`);

            // Check footer baseline on EVERY page of the multi-page PDF and verify no overlap with content
            const bbox3 = spawnSync("pdftotext", ["-bbox-layout", path.join(profile, "din-3p.pdf"), "-"], { encoding: "utf8" }).stdout;
            const pages = bbox3.split("<page ").slice(1);
            assert.equal(pages.length, pdf3.getPageCount());
            for (let i = 0; i < pages.length; i++) {
                const pageXml = pages[i];
                const footerMatch = pageXml.match(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">Bankverbindung<\/word>/);
                assert.ok(footerMatch, `Multi-page PDF page ${i + 1} must contain pinned footer`);
                const footerTopMm = parseFloat(footerMatch[2]) * ptToMm;
                const footerBottomMm = parseFloat(footerMatch[4]) * ptToMm;
                assert.ok(footerTopMm >= 260 && footerBottomMm <= 290, `Page ${i + 1} footer (${footerTopMm.toFixed(1)}..${footerBottomMm.toFixed(1)}mm) must be pinned near page bottom`);
                const itemMatches = [...pageXml.matchAll(/<word xMin="[\d.]+" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">Fertigungsposition<\/word>/g)];
                for (const m of itemMatches) {
                    const itemBottomMm = parseFloat(m[2]) * ptToMm;
                    assert.ok(itemBottomMm < footerTopMm - 2, `Page ${i + 1} item bottom ${itemBottomMm.toFixed(1)}mm must not overlap footer top ${footerTopMm.toFixed(1)}mm`);
                }
            }
        }

        assert.deepEqual(errors, []);
        console.log(`PASS: A4 DIN 5008 Form B geometry (${geom.addrTopMm.toFixed(1)}mm top, ${geom.addrLeftMm.toFixed(1)}mm left), logo sizes (${Math.round(heights.small)}/${Math.round(heights.medium)}/${Math.round(heights.large)}px), 1p & ${pdf3.getPageCount()}p PDFs.`);
    } finally {
        await app.close();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
