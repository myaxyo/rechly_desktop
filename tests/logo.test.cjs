const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { getDefaultStore } = require("../out/storeDefaults.js");
const { validateStore } = require("../out/storageValidation.js");
const { createRechlyBackupBundle, executeMigrationImport } = require("../out/migration.js");
const { readLoadedUiSource } = require("./readUiSource.cjs");

const SAMPLE_LOGO_DATA_URL =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("Company Logo Integration & Parity", () => {
    it("validates store with company logo_base64 data URL", () => {
        const store = getDefaultStore();
        store.company.logo_base64 = SAMPLE_LOGO_DATA_URL;

        const validated = validateStore(store);
        assert.equal(validated.company.logo_base64, SAMPLE_LOGO_DATA_URL);
    });

    it("rejects invalid non-string company logo_base64 values", () => {
        const store = getDefaultStore();
        store.company.logo_base64 = 12345;
        assert.throws(() => validateStore(store), /logo_base64 muss Text sein/);

        store.company.logo_base64 = true;
        assert.throws(() => validateStore(store), /logo_base64 muss Text sein/);

        store.company.logo_base64 = { url: "test.png" };
        assert.throws(() => validateStore(store), /logo_base64 muss Text sein/);
    });

    it("includes logo_base64 in RechlyBackupBundle and restores it on migration import", () => {
        const store = getDefaultStore();
        store.company.logo_base64 = SAMPLE_LOGO_DATA_URL;

        const bundle = createRechlyBackupBundle(store);
        assert.ok(bundle.company);
        assert.equal(bundle.company.logo_base64, SAMPLE_LOGO_DATA_URL);

        // Import into a target store
        const targetStore = getDefaultStore();
        delete targetStore.company.logo_base64;

        const { result, updatedStore } = executeMigrationImport(targetStore, {
            company: bundle.company,
        });

        assert.equal(result.companyUpdated, true);
        assert.equal(updatedStore.company.logo_base64, SAMPLE_LOGO_DATA_URL);

        // Verify strict validateStore passes
        const validated = validateStore(updatedStore);
        assert.equal(validated.company.logo_base64, SAMPLE_LOGO_DATA_URL);
    });

    it("preserves existing logo_base64 when incoming migration payload does not specify one", () => {
        const store = getDefaultStore();
        store.company.logo_base64 = SAMPLE_LOGO_DATA_URL;

        const { result, updatedStore } = executeMigrationImport(store, {
            company: {
                name: "Updated Name Only",
            },
        });

        assert.equal(result.companyUpdated, true);
        assert.equal(updatedStore.company.name, "Updated Name Only");
        assert.equal(updatedStore.company.logo_base64, SAMPLE_LOGO_DATA_URL);
    });

    it("verifies template and UI integration in the loaded UI", () => {
        const uiHtml = readLoadedUiSource();

        // Classic template embeds escaped logo when present
        assert.ok(
            uiHtml.includes('comp.logo_base64 ? `<div') && uiHtml.includes('src="${esc(comp.logo_base64)}" alt="${DT(\'Firmenlogo\')}"'),
            "Classic DIN 5008 template must embed logo when comp.logo_base64 is present",
        );

        // Modern template embeds escaped logo when present
        assert.ok(
            uiHtml.includes('function getModernInvoiceHtml') &&
                uiHtml.slice(uiHtml.indexOf('function getModernInvoiceHtml'), uiHtml.indexOf('function getMinimalInvoiceHtml')).includes('src="${esc(comp.logo_base64)}" alt="${DT(\'Firmenlogo\')}"'),
            "Modern template must embed logo when comp.logo_base64 is present",
        );

        // Minimal template embeds escaped logo when present
        assert.ok(
            uiHtml.includes('function getMinimalInvoiceHtml') &&
                uiHtml.slice(uiHtml.indexOf('function getMinimalInvoiceHtml'), uiHtml.indexOf('function previewInvoice')).includes('src="${esc(comp.logo_base64)}" alt="${DT(\'Firmenlogo\')}"'),
            "Minimal template must embed logo when comp.logo_base64 is present",
        );

        // Settings view has logo management card
        assert.ok(uiHtml.includes('id="settings-logo-input"'), "Settings must have logo file input");
        assert.ok(uiHtml.includes('id="settings-logo-preview-box"'), "Settings must have logo preview box");
        assert.ok(uiHtml.includes('handleLogoFileSelect'), "Settings must handle logo file selection");
        assert.ok(uiHtml.includes('handleRemoveLogo'), "Settings must handle logo removal");

        // Sidebar header has logo container
        assert.ok(uiHtml.includes('id="sidebar-company-logo"'), "Sidebar must have logo image element");

        // Onboarding has logo upload
        assert.ok(uiHtml.includes('id="onb-logo-input"'), "Onboarding must have logo file input");
        assert.ok(uiHtml.includes('onbHandleLogoSelect'), "Onboarding must handle logo file selection");
        assert.ok(uiHtml.includes('id="set-logo-size"'), "Settings must have logo size selector");
    });

    it("validates company logo_size enum and round-trips through backup bundle", () => {
        for (const size of ["small", "medium", "large"]) {
            const store = getDefaultStore();
            store.company.logo_size = size;
            const validated = validateStore(store);
            assert.equal(validated.company.logo_size, size);
        }

        const invalidStore = getDefaultStore();
        invalidStore.company.logo_size = "giant";
        assert.throws(() => validateStore(invalidStore), /Logo-Größe ungültig/);

        const source = getDefaultStore();
        source.company.name = "Logo Size GmbH";
        source.company.vat_id = "DE555444333";
        source.company.logo_size = "large";
        const bundle = createRechlyBackupBundle(source);
        assert.equal(bundle.company.logo_size, "large");

        const target = getDefaultStore();
        const { updatedStore } = executeMigrationImport(target, { company: bundle.company });
        assert.equal(updatedStore.company.logo_size, "large");
        validateStore(updatedStore);
    });
});

function readPngDimensions(filePath) {
    const buf = fs.readFileSync(filePath);
    assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `${path.basename(filePath)} must be a valid PNG`);
    return {
        width: buf.readUInt32BE(16),
        height: buf.readUInt32BE(20),
        sha256: crypto.createHash("sha256").update(buf).digest("hex"),
    };
}

describe("Rechly App Brand Logo (Web Parity)", () => {
    const root = path.resolve(__dirname, "..");

    it("ships the Rechly Web logo in ui/logo.png and build/icon.png", () => {
        const uiLogo = readPngDimensions(path.join(root, "ui", "logo.png"));
        assert.equal(uiLogo.width, 512);
        assert.equal(uiLogo.height, 512);
        assert.equal(
            uiLogo.sha256,
            "be6fa3ec80c38ceb59f2fb2d2fd8352d5cf701ece6a356ff00a1deb9d7b575a9",
            "ui/logo.png must match rechly_web/public/logo.png",
        );

        const buildIcon = readPngDimensions(path.join(root, "build", "icon.png"));
        assert.equal(buildIcon.width, 1024);
        assert.equal(buildIcon.height, 1024);
        assert.notEqual(
            buildIcon.sha256.slice(0, 8),
            "897be86c",
            "build/icon.png must no longer be the legacy dark-navy R icon",
        );
    });

    it("uses ui/logo.png across shell, onboarding, recovery, offline, and main process", () => {
        const shellJs = fs.readFileSync(path.join(root, "ui", "shell.js"), "utf8");
        assert.ok(shellJs.includes('<img class="app-brand-logo" src="logo.png"'), "Sidebar brand must render logo.png");
        assert.ok(!shellJs.includes('<div class="app-brand"><span>R</span>'), "Sidebar brand must not use legacy letter R placeholder");

        const indexHtml = fs.readFileSync(path.join(root, "ui", "index.html"), "utf8");
        assert.ok(indexHtml.includes('<link rel="icon" type="image/png" href="logo.png">'), "index.html must include favicon");

        const recoveryHtml = fs.readFileSync(path.join(root, "ui", "recovery.html"), "utf8");
        assert.ok(recoveryHtml.includes('href="logo.png"') && recoveryHtml.includes('src="logo.png"'), "recovery.html must include Rechly logo and favicon");

        const offlineHtml = fs.readFileSync(path.join(root, "offline.html"), "utf8");
        assert.ok(offlineHtml.includes('href="ui/logo.png"') && offlineHtml.includes('src="ui/logo.png"'), "offline.html must include Rechly logo and favicon");

        const appJs = fs.readFileSync(path.join(root, "ui", "app.js"), "utf8");
        assert.ok(appJs.includes('class="onb-brand-logo" src="logo.png"'), "Onboarding welcome screen must render logo.png");

        const mainTs = fs.readFileSync(path.join(root, "src", "main.ts"), "utf8");
        assert.ok(mainTs.includes('path.join(__dirname, "..", "ui", "logo.png")'), "main.ts must load ui/logo.png for window/dock/about icons");
    });
});
