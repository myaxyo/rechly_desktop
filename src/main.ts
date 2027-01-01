import "./singleInstance";
import {
    saveTimeEntry, deleteTimeEntry, startTimer, stopTimer, createTimeInvoice,
    deleteInvoiceAndUnlink, validateProjectExpense, assertProjectUnused,
    projectReports, nextInvoiceNumber, timeCsv,
} from "./worklog";
import { validateEvent, occurrences, exportCalendar, importCalendar, localStamp } from "./calendar";
import { collection, emptyBusiness, saveBusinessRecord, deleteBusinessRecord, documentHtml } from "./business";
import { randomUUID } from "node:crypto";
import { applySkontoPayment, computeDuePayableAmount, stampPaymentDate, validateInvoice, validateOffer } from "./invoiceValidation";
import { buildMailtoUrl, invoiceMailContent, isMailtoUrl } from "./mailto";
import { normalizeIntroText } from "./introText";
import { createDunningNotice } from "./dunning";
import { assertInvoiceDeletable, assertInvoiceUpdateAllowed, assertVatRate } from "./invoiceRules";
import { normalizeDocumentOptions, dueDateFor, localIsoDate as localDocumentDate } from "./documentStyle";
import { parseCountryCode, parseDeliveryLocations, parseIdentifier } from "./identifiers";
import { invoicePaymentQr, dunningPaymentQr } from "./invoicePayment";
import {
    app,
    Notification,
    BrowserWindow,
    Menu,
    dialog,
    nativeImage,
    shell,
    ipcMain,
    nativeTheme,
    screen,
    type MenuItemConstructorOptions,
} from "electron";
import * as path from "node:path";
import * as fs from "node:fs";

import store, { profileManager } from "./store";
import { companySlug } from "./profileManager";
import { BackupSelection } from "./backupService";
import { checkPassword } from "./backupCrypto";
import { generateXRechnungXML, generateZugferdXML, generateDatevExport, eInvoiceSellerIdentifierWarning, eInvoiceReverseChargeWarning, eInvoiceZeroVatWarning } from "./eRechnung";
import { createZugferdPdf } from "./zugferdPdf";
import { T, DT, activeLanguages } from "./i18n";
import { loadLanguageSettings, saveLanguageSettings } from "./languagePrefs";
import { loadWindowPrefs, saveWindowPrefs, normalizeAppearance, windowBackground, MIN_BOUNDS, type Appearance } from "./windowPrefs";
import {
    MIGRATION_SOURCES,
    CLIENT_FIELD_DEFINITIONS,
    PRODUCT_FIELD_DEFINITIONS,
    INVOICE_FIELD_DEFINITIONS,
    EXPENSE_FIELD_DEFINITIONS,
    autoDetectColumnMapping,
    createRechlyBackupBundle,
    decodeFileBuffer,
    executeMigrationImport,
    extractXmlFromPdf,
    generateSampleCsvTemplate,
    mapRowsToClientsWithIssues,
    mapRowsToExpenses,
    mapRowsToInvoicesWithIssues,
    mapRowsToProducts,
    normalizeExpenseCategory,
    parseCsvTextToRows,
    parseEInvoiceXmlForMigration,
    type InvalidClientRow,
    type InvalidInvoiceRow,
    type MigrationEntityType,
    type MigrationImportPayload,
    type MigrationImportResult,
    type NormalizedMigrationClient,
    type NormalizedMigrationExpense,
    type NormalizedMigrationInvoice,
    type NormalizedMigrationProduct,
    type ParsedMigrationEInvoice,
    type RechlyBackupBundle,
} from "./migration";
import {
    checkOllama,
    testOpenAi,
    testAnthropic,
    parseInvoiceDraft,
    pullOllamaModel,
    deleteOllamaModel,
} from "./ai";
import { detectOllama, launchOllama, getSystemProfile } from "./setup";
import { checkGitHubReleaseUpdate, downloadUpdateAsset, installDownloadedUpdate } from "./updater";
import { getNextInvoiceNumber, advanceInvoiceNumberCounter } from "./invoiceNumbering";
import { copiesInProgress } from "./snapshotCopies";
import { advanceCustomerNumberCounter, assignMissingCustomerNumbers, customerNumberFor, getNextCustomerNumber } from "./customerNumbers";
import {
    RECHLY_MODEL_FAMILY,
    type AiSettings,
    type AppInfo,
    type AppUpdateInfo,
    type AppUpdateProgress,
    type Client,
    type Company,
    type CompleteOnboardingRequest,
    type Draft,
    type Expense,
    type ExportResult,
    type Invoice,
    type InvoiceTemplate,
    type ModelTierId,
    type OnboardingState,
    type Offer,
    type Product,
} from "./types";

/** Records created by the default vault so first-time users can try the app. */
const SAMPLE_IDS = {
    invoices: ["inv-sample-1"],
    clients: ["client-sample-1"],
    expenses: ["exp-1"],
};

let mainWindow: BrowserWindow | null = null;

const APP_ICON_PATH = path.join(__dirname, "..", "ui", "logo.png");
function getAppIconPath(): string | undefined {
    return fs.existsSync(APP_ICON_PATH) ? APP_ICON_PATH : undefined;
}
function getAppIconImage(): Electron.NativeImage | undefined {
    const iconPath = getAppIconPath();
    if (!iconPath) return undefined;
    const img = nativeImage.createFromPath(iconPath);
    return img.isEmpty() ? undefined : img;
}

let storageFailure = "";
const backupSelection = new BackupSelection();
// In-flight work that must finish in the current company before a switch.
let backupInFlight = 0;
let ollamaPullInFlight = false;
let companySwitchInFlight = false;
let reminderTimer: ReturnType<typeof setInterval> | null = null;

function windowTitle(): string {
    try {
        return T('Rechly Desktop — {0}', [profileManager.activeProfile().name]);
    } catch {
        return "Rechly Desktop";
    }
}
function updateWindowTitle(): void {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(windowTitle());
}
const createWindow = () => {
    const appIconPath = getAppIconPath();
    // The window opens where it was closed, in the appearance that was chosen (see windowPrefs.ts).
    const userDataDir = app.getPath("userData");
    const prefs = loadWindowPrefs(userDataDir, screen.getAllDisplays().map((d) => d.workArea));
    nativeTheme.themeSource = prefs.appearance;
    mainWindow = new BrowserWindow({
        ...prefs.bounds,
        minWidth: MIN_BOUNDS.width,
        minHeight: MIN_BOUNDS.height,
        title: windowTitle(),
        ...(appIconPath ? { icon: appIconPath } : {}),
        titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
        trafficLightPosition: { x: 16, y: 16 },
        backgroundColor: windowBackground(prefs.appearance, nativeTheme.shouldUseDarkColors),
        show: false,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
        },
    });

    // Load local offline desktop UI (compiled code lives in out/, UI in ui/)
    mainWindow.loadFile(path.join(__dirname, "..", "ui", storageFailure ? "recovery.html" : "index.html"));

    mainWindow.once("ready-to-show", () => {
        if (prefs.maximized) mainWindow?.maximize();
        mainWindow?.show();
    });

    // Remember size and position (of the normal, not the maximized or full-screen window).
    let saveBoundsTimer: ReturnType<typeof setTimeout> | null = null;
    const saveBounds = () => {
        const win = mainWindow;
        if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
        saveWindowPrefs(userDataDir, { bounds: win.getNormalBounds(), maximized: win.isMaximized() });
    };
    const scheduleSaveBounds = () => {
        if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
        saveBoundsTimer = setTimeout(saveBounds, 400);
    };
    mainWindow.on("resize", scheduleSaveBounds);
    mainWindow.on("move", scheduleSaveBounds);
    mainWindow.on("maximize", scheduleSaveBounds);
    mainWindow.on("unmaximize", scheduleSaveBounds);
    mainWindow.on("close", () => {
        if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
        saveBounds();
    });

    mainWindow.on("closed", () => {
        mainWindow = null;
    });

    // Right-click in a text field or on marked text: the usual editing menu of the system.
    mainWindow.webContents.on("context-menu", (_event, params) => {
        const hasSelection = params.selectionText.trim().length > 0;
        if (!params.isEditable && !hasSelection) return;
        const template: MenuItemConstructorOptions[] = [];
        if (params.isEditable && params.misspelledWord) {
            for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
                template.push({ label: suggestion, click: () => mainWindow?.webContents.replaceMisspelling(suggestion) });
            }
            if (template.length) template.push({ type: "separator" });
        }
        if (params.isEditable) {
            template.push(
                { role: "undo", label: T("Rückgängig"), enabled: params.editFlags.canUndo },
                { role: "redo", label: T("Wiederholen"), enabled: params.editFlags.canRedo },
                { type: "separator" },
                { role: "cut", label: T("Ausschneiden"), enabled: params.editFlags.canCut },
            );
        }
        template.push({ role: "copy", label: T("Kopieren"), enabled: hasSelection && params.editFlags.canCopy });
        if (params.isEditable) {
            template.push(
                { role: "paste", label: T("Einfügen"), enabled: params.editFlags.canPaste },
                { type: "separator" },
                { role: "selectAll", label: T("Alles auswählen"), enabled: params.editFlags.canSelectAll },
            );
        }
        Menu.buildFromTemplate(template).popup({ window: mainWindow ?? undefined });
    });

    // The OS title always names the active company; the page <title> must not
    // overwrite it, otherwise two companies would look identical.
    mainWindow.on("page-title-updated", (event) => {
        event.preventDefault();
        updateWindowTitle();
    });

    // Open external links in user default browser
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        shell.openExternal(url);
        return { action: "deny" };
    });
};

// ─── Native Menus ─────────────────────────────────────────────────────────────

/** Menu entries act in the page: it knows the open page, unsaved input and the setup assistant. */
function sendMenuCommand(command: string): void {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.webContents.send("menu:command", command);
}

const buildMenu = () => {
    const isMac = process.platform === "darwin";
    const macAppMenu: MenuItemConstructorOptions[] = isMac
        ? [
              {
                  label: "Rechly",
                  submenu: [
                      { role: "about", label: T("Über Rechly Desktop") },
                      { type: "separator" },
                      { role: "hide", label: T("Ausblenden") },
                      { role: "hideOthers", label: T("Andere ausblenden") },
                      { role: "unhide", label: T("Alle einblenden") },
                      { type: "separator" },
                      { role: "quit", label: T("Rechly beenden") },
                  ],
              },
          ]
        : [];
    const template: MenuItemConstructorOptions[] = [
        ...macAppMenu,
        {
            label: T("Datei"),
            submenu: [
                {
                    label: T("Neue Rechnung"),
                    accelerator: "CmdOrCtrl+N",
                    click: () => sendMenuCommand("new-invoice"),
                },
                {
                    label: T("Neues Angebot"),
                    accelerator: "CmdOrCtrl+Shift+N",
                    click: () => sendMenuCommand("new-offer"),
                },
                { label: T("Neuer Kunde"), click: () => sendMenuCommand("new-client") },
                { label: T("Beleg erfassen"), click: () => sendMenuCommand("new-expense") },
                { type: "separator" },
                {
                    label: T("Drucken"),
                    accelerator: "CmdOrCtrl+P",
                    click: () => mainWindow?.webContents.print(),
                },
                { type: "separator" },
                {
                    label: T("DATEV Export erstellen…"),
                    click: async () => exportDatevHandler(),
                },
                {
                    label: T("Datenbank sichern (Backup)…"),
                    click: () => mainWindow?.webContents.send("backup:requestExport"),
                },
                { type: "separator" },
                isMac ? { role: "close", label: T("Fenster schließen") } : { role: "quit", label: T("Beenden") },
            ],
        },
        {
            label: T("Bearbeiten"),
            submenu: [
                { role: "undo", label: T("Rückgängig") },
                { role: "redo", label: T("Wiederholen") },
                { type: "separator" },
                { role: "cut", label: T("Ausschneiden") },
                { role: "copy", label: T("Kopieren") },
                { role: "paste", label: T("Einfügen") },
                { role: "selectAll", label: T("Alles auswählen") },
            ],
        },
        {
            label: T("Gehe zu"),
            submenu: [
                { label: T("Suchen und springen …"), accelerator: "CmdOrCtrl+K", click: () => sendMenuCommand("search") },
                { type: "separator" },
                { label: T("Übersicht"), accelerator: "CmdOrCtrl+1", click: () => sendMenuCommand("go:dashboard") },
                { label: T("Rechnungen"), accelerator: "CmdOrCtrl+2", click: () => sendMenuCommand("go:invoices") },
                { label: T("Angebote"), accelerator: "CmdOrCtrl+3", click: () => sendMenuCommand("go:offers") },
                { label: T("Kunden"), accelerator: "CmdOrCtrl+4", click: () => sendMenuCommand("go:clients") },
                { label: T("Leistungen & Artikel"), accelerator: "CmdOrCtrl+5", click: () => sendMenuCommand("go:products") },
                { label: T("Ausgaben & Belege"), accelerator: "CmdOrCtrl+6", click: () => sendMenuCommand("go:expenses") },
                { label: T("Business Cockpit"), accelerator: "CmdOrCtrl+7", click: () => sendMenuCommand("go:business") },
                { label: T("Mein Kalender"), accelerator: "CmdOrCtrl+8", click: () => sendMenuCommand("go:calendar") },
                { label: T("Zeiten & Abrechnung"), accelerator: "CmdOrCtrl+9", click: () => sendMenuCommand("go:worklog") },
                { type: "separator" },
                { label: T("Einstellungen …"), accelerator: "CmdOrCtrl+,", click: () => sendMenuCommand("settings") },
            ],
        },
        {
            label: T("Ansicht"),
            submenu: [
                { label: T("Seitenleiste ein- oder ausklappen"), accelerator: "CmdOrCtrl+B", click: () => sendMenuCommand("toggle-sidebar") },
                { type: "separator" },
                { role: "reload", label: T("Neu laden"), accelerator: "CmdOrCtrl+R" },
                { role: "forceReload", label: T("Neu laden erzwingen"), accelerator: "CmdOrCtrl+Shift+R" },
                { role: "toggleDevTools", label: T("Entwicklertools (DevTools)"), accelerator: "CmdOrCtrl+Alt+I" },
                { type: "separator" },
                { role: "resetZoom", label: T("Normalgröße") },
                { role: "zoomIn", label: T("Vergrößern") },
                { role: "zoomOut", label: T("Verkleinern") },
                { type: "separator" },
                { role: "togglefullscreen", label: T("Vollbild") },
            ],
        },
        {
            label: T("Hilfe"),
            submenu: [
                {
                    label: T("Über Rechly Desktop"),
                    click: () => dialog.showMessageBox({
                        type: "info", title: T("Über Rechly"),
                        ...(getAppIconImage() ? { icon: getAppIconImage() } : {}),
                        message: `Rechly Desktop ${app.getVersion()}`,
                        detail: T("Ihr persönlicher Offline-Arbeitsplatz. Updates werden manuell installiert; Ihre Daten bleiben im lokalen Tresor."),
                    }),
                },
                {
                    label: T("jonprompter/rechly-v6-2b auf Ollama"),
                    click: () => shell.openExternal("https://ollama.com/jonprompter/rechly-v6-2b"),
                },
                {
                    label: T("jonprompter/rechly-v6-2b auf Hugging Face"),
                    click: () => shell.openExternal("https://huggingface.co/jonprompter/rechly-v6-2b"),
                },
                { type: "separator" },
                {
                    label: T("Rechly Web Plattform"),
                    click: () => shell.openExternal("https://rechly.de"),
                },
            ],
        },
    ];

    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
};

// ─── Export Helpers ──────────────────────────────────────────────────────────

async function exportDatevHandler(): Promise<ExportResult> {
    if (!mainWindow) return { success: false };
    const invoices = store.get("invoices") || [];
    const company: Company = store.get("company") || {};

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: T("DATEV Buchungsstapel exportieren"),
        defaultPath: T('EXTF_DATEV_Buchungen_{0}.csv', [localIsoDate()]),
        filters: [{ name: "CSV / DATEV", extensions: ["csv", "txt"] }],
    });

    if (canceled || !filePath) return { success: false };

    const csvContent = generateDatevExport(invoices, company);
    fs.writeFileSync(filePath, csvContent, "latin1"); // DATEV standard encoding
    shell.showItemInFolder(filePath);
    return { success: true, filePath };
}

async function exportBackupHandler(password: string): Promise<ExportResult> {
    checkPassword(password);
    if (!mainWindow) return { success: false };
    backupInFlight++;
    try {
        // Capture the company up front: the export always belongs to it.
        const active = profileManager.activeProfile();
        const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
            title: T('Sicherung der Firma „{0}“', [active.name]),
            defaultPath: T('Rechly_Backup_{0}_{1}.rechly-backup', [companySlug(active.name), localIsoDate()]),
            filters: [{ name: T("Rechly Backup"), extensions: ["rechly-backup"] }],
        });

        if (canceled || !filePath) return { success: false };
        if (profileManager.activeProfile().id !== active.id)
            throw new Error(T("Die Firma wurde gewechselt. Bitte starten Sie die Sicherung erneut."));

        await store.exportBackup(filePath, password);
        shell.showItemInFolder(filePath);
        return { success: true, filePath };
    } finally {
        backupInFlight--;
    }
}

// ─── Firmen (multi-company) ──────────────────────────────────────────────────

function assertSwitchAllowed(): void {
    if (companySwitchInFlight)
        throw new Error(T("Der Firmenwechsel läuft bereits."));
    if (backupInFlight > 0)
        throw new Error(T("Es läuft gerade eine Sicherung oder Wiederherstellung. Bitte warten Sie, bis der Vorgang abgeschlossen ist, und wechseln Sie dann die Firma."));
    if (ollamaPullInFlight)
        throw new Error(T("Es wird gerade ein KI-Modell heruntergeladen. Bitte warten Sie, bis der Download abgeschlossen ist, und wechseln Sie dann die Firma."));
}

/** Option A: swap the active store in-process, then reload the renderer so no
 * renderer global (currentStore, editors, modals, timers) can leak across. */
function switchCompany(id: unknown, force: boolean) {
    assertSwitchAllowed();
    if (typeof id !== "string") throw new Error(T("Ungültige Firma."));
    if (id === profileManager.activeProfile().id)
        return { success: true, active: profileManager.activeProfile() };
    if (!storageFailure && !force) {
        const running = store.get("runningTimer");
        if (running)
            return {
                success: false,
                needsConfirm: true,
                reason: T("In der aktuellen Firma läuft noch ein Zeittimer. Er bleibt gespeichert und zählt in dieser Firma weiter. Möchten Sie trotzdem wechseln?"),
            };
    }
    companySwitchInFlight = true;
    try {
        backupSelection.clear();
        const wasFailure = Boolean(storageFailure);
        const active = profileManager.switchTo(id);
        afterCompanyChange(wasFailure);
        return { success: true, active };
    } finally {
        companySwitchInFlight = false;
    }
}

/** The active company changed: refresh title/timers and reload the renderer. */
function afterCompanyChange(wasFailure: boolean) {
    storageFailure = "";
    updateWindowTitle();
    startReminderTimer();
    setTimeout(() => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (wasFailure)
            mainWindow.loadFile(path.join(__dirname, "..", "ui", "index.html"));
        else mainWindow.webContents.reload();
    }, 30);
}

ipcMain.handle("companies:list", () => profileManager.list());
ipcMain.handle("companies:active", () => profileManager.activeProfile());
ipcMain.handle("companies:create", (_e, name: unknown, force?: unknown) => {
    assertSwitchAllowed();
    const profile = profileManager.createCompany(name);
    try {
        return { profile, ...switchCompany(profile.id, force === true) };
    } catch (error) {
        // The empty company exists and can be opened later from the list.
        throw new Error(
            T('Die Firma „{0}“ wurde angelegt, der Wechsel ist aber fehlgeschlagen: {1}', [profile.name, error instanceof Error ? error.message : String(error)]),
        );
    }
});
ipcMain.handle("companies:rename", (_e, id: unknown, name: unknown) => {
    const profile = profileManager.renameCompany(id, name);
    if (profile.id === profileManager.activeProfile().id) updateWindowTitle();
    return profile;
});
ipcMain.handle("companies:switch", (_e, id: unknown, force?: unknown) =>
    switchCompany(id, force === true),
);
ipcMain.handle("companies:deleteInfo", (_e, id: unknown) => {
    const info = profileManager.describeDeletion(id);
    if (info.isActive && !storageFailure) info.runningTimer = Boolean(store.get("runningTimer"));
    return info;
});
ipcMain.handle("companies:delete", (_e, id: unknown, typedName: unknown) => {
    assertSwitchAllowed();
    companySwitchInFlight = true;
    try {
        backupSelection.clear();
        const wasFailure = Boolean(storageFailure);
        const result = profileManager.deleteCompany(id, typedName);
        if (result.switched) afterCompanyChange(wasFailure);
        return result;
    } finally {
        companySwitchInFlight = false;
    }
});

// Project work, billing and reports share the local vault transaction boundary.
ipcMain.handle("work:get", () => {
    const data = store.getAll();
    return { store: data, reports: projectReports(data), nextInvoiceNumber: nextInvoiceNumber(data) };
});
ipcMain.handle("work:save", (_e, raw: unknown) => store.transaction(draft => saveTimeEntry(draft, raw)));
ipcMain.handle("work:delete", (_e, id: unknown) => store.transaction(draft => deleteTimeEntry(draft, id)));
ipcMain.handle("work:start", (_e, raw: unknown) => store.transaction(draft => startTimer(draft, raw)));
ipcMain.handle("work:stop", (_e, minutes: unknown) => store.transaction(draft => stopTimer(draft, minutes)));
ipcMain.handle("work:cancel", () => store.set("runningTimer", null));
ipcMain.handle("work:invoice", (_e, raw: unknown) => store.transaction(draft => createTimeInvoice(draft, raw)));
ipcMain.handle("work:export", async () => {
    const result = await dialog.showSaveDialog({
        title: T("Zeiten exportieren"), defaultPath: "Rechly-Zeiten.csv",
        filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (result.canceled || !result.filePath) return { success: false };
    fs.writeFileSync(result.filePath, timeCsv(store.getAll()), "utf8");
    return { success: true };
});

ipcMain.handle("calendar:list", (_e, from: string, to: string) => {
    const events = store.get("calendar") || [];
    return {events, occurrences:occurrences(events,from,to)};
});
ipcMain.handle("calendar:save", (_e, raw: unknown) => {
    const events = store.get("calendar") || [];
    const event = validateEvent(raw, events);
    if(events.length>=10000&&!events.some(e=>e.id===event.id))throw new Error(T("Maximal 10.000 Termine pro Kalender."));
    store.set("calendar", [event,...events.filter(e=>e.id!==event.id)]);
    checkCalendarReminders();
    return event;
});
ipcMain.handle("calendar:delete", (_e, id: string, occurrenceDate?: string) => {
    const events = store.get("calendar") || [];
    const event = events.find(e=>e.id===id);
    if(!event)throw new Error(T("Termin nicht gefunden."));
    if(occurrenceDate && event.repeat!=="none") {
        const updated = validateEvent({...event,exceptions:[...event.exceptions,occurrenceDate]},events);
        store.set("calendar",events.map(e=>e.id===id?updated:e));
    } else store.set("calendar",events.filter(e=>e.id!==id));
    return true;
});
ipcMain.handle("calendar:export", async () => {
    const result = await dialog.showSaveDialog({title:T("Kalender exportieren"),defaultPath:"Rechly-Kalender.ics",filters:[{name:"iCalendar",extensions:["ics"]}]});
    if(result.canceled||!result.filePath)return {success:false};
    fs.writeFileSync(result.filePath,exportCalendar(store.get("calendar")||[]),"utf8");return {success:true};
});
ipcMain.handle("calendar:import", async () => {
    const result = await dialog.showOpenDialog({title:T("Kalender importieren"),properties:["openFile"],filters:[{name:"iCalendar",extensions:["ics"]}]});
    if(result.canceled||!result.filePaths[0])return {success:false};
    if(fs.statSync(result.filePaths[0]).size>5*1024*1024)throw new Error(T("Kalenderdatei ist größer als 5 MB."));
    const events = store.get("calendar") || [];
    const imported = importCalendar(fs.readFileSync(result.filePaths[0],"utf8"),events);
    if(imported.length>10000)throw new Error(T("Maximal 10.000 Termine pro Kalender."));
    const count=imported.length-events.length;
    const confirmation=await dialog.showMessageBox({type:"question",title:T("Kalender importieren"),message:T('{0} neue Termine importieren?', [count]),detail:T("Bereits bekannte Kennungen werden übersprungen. Vorhandene Termine werden nicht ersetzt."),buttons:[T("Abbrechen"),T("Importieren")],defaultId:1,cancelId:0});
    if(confirmation.response!==1)return {success:false};
    store.set("calendar",imported);return {success:true,count};
});
function startReminderTimer(): void {
    if (reminderTimer || storageFailure) return;
    checkCalendarReminders();
    // The callback reads through the delegating store, so after a company
    // switch it only ever sees the newly active company's calendar.
    reminderTimer = setInterval(checkCalendarReminders, 30000);
}
function checkCalendarReminders(): void {
    if(!Notification.isSupported())return;
    try {
        const now=new Date();const from=new Date(now);from.setDate(from.getDate()-2);from.setHours(0,0,0,0);
        const to=new Date(now);to.setDate(to.getDate()+2);to.setHours(0,0,0,0);
        const seen=store.get("calendarReminders")||[];
        let changed=false;
        for(const event of occurrences(store.get("calendar")||[],localStamp(from),localStamp(to))) {
            if(event.reminder<0)continue;
            const due=new Date(event.occurrenceStart).getTime()-event.reminder*60000;
            const key=`${event.id}:${event.occurrenceStart}:${event.updated_at}`;
            // Do not flood the user with missed reminders after a long shutdown.
            if(due>now.getTime()||due<now.getTime()-5*60000||seen.includes(key))continue;
            const notificationIcon = getAppIconPath();
            const notification=new Notification({title:event.title,body:`${event.allDay?T("Ganztägig"):new Date(event.occurrenceStart).toLocaleString(activeLanguages().ui === "en" ? "en-GB" : "de-DE")}${event.location?" · "+event.location:""}`,...(notificationIcon?{icon:notificationIcon}:{})});
            notification.on("click",()=>{mainWindow?.show();mainWindow?.focus();});
            notification.show();seen.push(key);changed=true;
        }
        if(changed)store.set("calendarReminders",seen.slice(-2000));
    } catch(error) { console.error("Kalender-Erinnerung konnte nicht angezeigt werden",error); }
}

ipcMain.handle("business:get", () => store.get("business") || emptyBusiness());
ipcMain.handle("business:save", (_e, key: unknown, record: unknown) => {
    const next = saveBusinessRecord(store.get("business") || emptyBusiness(), collection(key), record, (store.get("clients") || []).map(c=>c.id));
    store.set("business", next);
    return next;
});
ipcMain.handle("business:delete", (_e, key: unknown, id: unknown) => {
    if (key === "projects") assertProjectUnused(store.getAll(), id);
    const next = deleteBusinessRecord(store.get("business") || emptyBusiness(), collection(key), id);
    store.set("business", next);
    return next;
});
ipcMain.handle("business:export", async (_e, id: string, format: unknown): Promise<ExportResult> => {
    if (format !== "pdf" && format !== "txt") throw new Error(T("Unbekanntes Exportformat."));
    const doc = (store.get("business") || emptyBusiness()).documents.find(d=>d.id===id);
    if (!doc) throw new Error(T("Dokument nicht gefunden."));
    const result = await dialog.showSaveDialog({ title: T("Dokument exportieren"), defaultPath: `${doc.title.replace(/[^a-zA-Z0-9äöüÄÖÜß _-]/g, "_")}.${format}`, filters: [{name:format.toUpperCase(),extensions:[format]}] });
    if (result.canceled || !result.filePath) return {success:false};
    if (format === "txt") fs.writeFileSync(result.filePath, `${doc.title}\n\n${doc.recipient}\n\n${doc.body}`, "utf8");
    else {
        const win = new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
        try {
            await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(documentHtml(doc, store.get("company")?.name || "")));
            fs.writeFileSync(result.filePath, await win.webContents.printToPDF({pageSize:"A4",printBackground:true,preferCSSPageSize:true}));
        } finally { win.destroy(); }
    }
    return {success:true,filePath:result.filePath};
});

// ─── IPC Handlers ────────────────────────────────────────────────────────────

ipcMain.handle("store:get", () => store.getAll());
ipcMain.handle("company:get", () => store.get("company"));
ipcMain.handle("company:save", (_e, data: Company) => {
    const cleaned: Company = normalizeDocumentOptions({ ...data });
    const invIntro = normalizeIntroText(cleaned.intro_text_invoice);
    if (invIntro !== undefined) cleaned.intro_text_invoice = invIntro;
    else delete cleaned.intro_text_invoice;
    const offIntro = normalizeIntroText(cleaned.intro_text_offer);
    if (offIntro !== undefined) cleaned.intro_text_offer = offIntro;
    else delete cleaned.intro_text_offer;
    const sellerId = parseIdentifier(cleaned.seller_identifier);
    if (sellerId) cleaned.seller_identifier = sellerId;
    else delete cleaned.seller_identifier;
    store.set("company", cleaned);
    return true;
});

// Invoices
/** Local calendar date (YYYY-MM-DD) for user-facing dates such as the payment date. */
function localIsoDate(date = new Date()): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
ipcMain.handle("invoices:getAll", () => store.get("invoices") || []);
ipcMain.handle("invoices:getNextNumber", () => {
    const company = store.get("company") || {};
    const invoices = store.get("invoices") || [];
    return getNextInvoiceNumber({ company, invoices });
});
/** Invoice data from the renderer; `with_skonto` says that the recorded payment came in with Skonto deducted. */
type InvoiceInput = Draft<Invoice> & { with_skonto?: boolean };
ipcMain.handle("invoices:create", (_e, { with_skonto: withSkonto, ...data }: InvoiceInput) => {
    const invoices = store.get("invoices") || [];
    const newInvoice = applySkontoPayment(undefined, validateInvoice(stampPaymentDate(undefined, {
        ...data,
        id: `inv-${randomUUID()}`,
        created_at: Date.now(),
    }, localIsoDate()), invoices, (store.get("clients") || []).map(c => c.id), { isSmallBusiness: Boolean(store.get("company")?.is_small_business) }), withSkonto);
    invoices.unshift(newInvoice);
    store.set("invoices", invoices);

    const company = store.get("company") || {};
    if (newInvoice.invoice_number && advanceInvoiceNumberCounter(company, newInvoice.invoice_number)) {
        store.set("company", company);
    }
    return newInvoice;
});
ipcMain.handle("invoices:update", (_e, id: string, input: InvoiceInput) => {
    const invoices = store.get("invoices") || [];
    const idx = invoices.findIndex((i) => i.id === id);
    if (idx !== -1) {
        assertInvoiceUpdateAllowed(invoices[idx], input);
        const { with_skonto: withSkonto, ...data } = input;
        invoices[idx] = applySkontoPayment(invoices[idx], validateInvoice(
            stampPaymentDate(invoices[idx], { ...invoices[idx], ...data, id, updated_at: Date.now() }, localIsoDate()),
            invoices,
            (store.get("clients") || []).map(c => c.id),
            // An invoice that already was § 13b stays valid if the company switched to § 19 later.
            { isSmallBusiness: Boolean(store.get("company")?.is_small_business) && invoices[idx].reverse_charge !== true },
        ), withSkonto);
        store.set("invoices", invoices);
        return invoices[idx];
    }
    return null;
});
ipcMain.handle("invoices:createDunningNotice", (_e, id: unknown, input: unknown) => {
    if (typeof id !== "string") throw new Error(T("Ungültige Rechnung."));
    const invoices = store.get("invoices") || [];
    const idx = invoices.findIndex((i) => i.id === id);
    if (idx === -1) throw new Error(T("Rechnung nicht gefunden."));
    const notice = createDunningNotice(invoices[idx], invoices, (input && typeof input === "object" ? input : {}) as { fee?: unknown; notes?: unknown }, localIsoDate());
    invoices[idx] = { ...invoices[idx], dunning_notices: [...(invoices[idx].dunning_notices || []), notice], updated_at: Date.now() };
    store.set("invoices", invoices);
    return notice;
});
ipcMain.handle("invoices:delete", (_e, id: string) => {
    store.transaction(draft => {
        assertInvoiceDeletable(draft.invoices.find((i) => i.id === id));
        deleteInvoiceAndUnlink(draft, id);
    });
    return true;
});

// Invoice Templates
ipcMain.handle("invoiceTemplates:getAll", () => store.get("invoiceTemplates") || []);
ipcMain.handle("invoiceTemplates:save", (_e, data: InvoiceTemplate) => {
    const templates = store.get("invoiceTemplates") || [];
    const id = data.id || `tpl-${randomUUID()}`;
    const idx = templates.findIndex((t) => t.id === id);
    const tplIntro = normalizeIntroText(data.intro_text);
    const item: InvoiceTemplate = {
        ...data,
        id,
        created_at: data.created_at || Date.now(),
    };
    if (tplIntro !== undefined) item.intro_text = tplIntro;
    else delete item.intro_text;
    if (idx !== -1) {
        templates[idx] = item;
    } else {
        templates.unshift(item);
    }
    store.set("invoiceTemplates", templates);
    return item;
});
ipcMain.handle("invoiceTemplates:delete", (_e, id: string) => {
    const templates = (store.get("invoiceTemplates") || []).filter((t) => t.id !== id);
    store.set("invoiceTemplates", templates);
    return true;
});

// Clients
ipcMain.handle("clients:getAll", () => store.get("clients") || []);
ipcMain.handle("clients:getNextNumber", () => getNextCustomerNumber({ company: store.get("company") || {}, clients: store.get("clients") || [] }));
/** Gives a number to every client without one; only on request of the user. Returns how many got one. */
ipcMain.handle("clients:assignNumbers", () => store.transaction((draft) => {
    const missing = draft.clients.filter((c) => !c.customer_number).length;
    draft.clients = assignMissingCustomerNumbers({ company: draft.company, clients: draft.clients });
    return missing;
}));
function keepCustomerNumber(client: Client, clients: Client[]): void {
    const number = customerNumberFor(client.customer_number, client.id, clients);
    if (number) client.customer_number = number;
    else delete client.customer_number;
}
function countCustomerNumber(client: Client): void {
    const company = store.get("company") || {};
    if (advanceCustomerNumberCounter(company, client.customer_number)) store.set("company", company);
}
ipcMain.handle("clients:create", (_e, data: Draft<Client>) => {
    const clients = store.get("clients") || [];
    const newClient: Client = {
        id: `client-${Date.now()}`,
        created_at: Date.now(),
        ...data,
    };
    newClient.country = parseCountryCode(newClient.country);
    const buyerId = parseIdentifier(newClient.buyer_identifier);
    if (buyerId) newClient.buyer_identifier = buyerId;
    else delete newClient.buyer_identifier;
    const locations = parseDeliveryLocations(newClient.delivery_locations);
    if (locations) newClient.delivery_locations = locations;
    else delete newClient.delivery_locations;
    keepCustomerNumber(newClient, clients);
    clients.unshift(newClient);
    store.set("clients", clients);
    countCustomerNumber(newClient);
    return newClient;
});
ipcMain.handle("clients:update", (_e, id: string, data: Draft<Client>) => {
    const clients = store.get("clients") || [];
    const idx = clients.findIndex((c) => c.id === id);
    if (idx !== -1) {
        const merged: Client = { ...clients[idx], ...data };
        if ("country" in data) merged.country = parseCountryCode(data.country);
        if ("buyer_identifier" in data) {
            const buyerId = parseIdentifier(data.buyer_identifier);
            if (buyerId) merged.buyer_identifier = buyerId;
            else delete merged.buyer_identifier;
        }
        if ("delivery_locations" in data) {
            const locations = parseDeliveryLocations(data.delivery_locations);
            if (locations) merged.delivery_locations = locations;
            else delete merged.delivery_locations;
        }
        if ("customer_number" in data) keepCustomerNumber(merged, clients);
        clients[idx] = merged;
        store.set("clients", clients);
        countCustomerNumber(merged);
        return clients[idx];
    }
    return null;
});
ipcMain.handle("clients:delete", (_e, id: string) => {
    if ([...(store.get("invoices") || []), ...(store.get("offers") || []), ...(store.get("business")?.projects || [])].some(doc => doc.client_id === id)) {
        throw new Error(T("Dieser Kunde wird in Rechnungen, Angeboten oder Projekten verwendet und kann nicht gelöscht werden."));
    }
    let clients = store.get("clients") || [];
    clients = clients.filter((c) => c.id !== id);
    store.set("clients", clients);
    return true;
});

// Products
ipcMain.handle("products:getAll", () => store.get("products") || []);
ipcMain.handle("products:create", (_e, data: Draft<Product>) => {
    const products = store.get("products") || [];
    assertVatRate(data?.tax_rate_percent);
    const newProduct: Product = {
        id: `prod-${Date.now()}`,
        ...data,
    };
    products.push(newProduct);
    store.set("products", products);
    return newProduct;
});
ipcMain.handle("products:update", (_e, id: string, data: Draft<Product>) => {
    const products = store.get("products") || [];
    const idx = products.findIndex((p) => p.id === id);
    assertVatRate(data?.tax_rate_percent);
    if (idx !== -1) {
        products[idx] = { ...products[idx], ...data };
        store.set("products", products);
        return products[idx];
    }
    return null;
});
ipcMain.handle("products:delete", (_e, id: string) => {
    let products = store.get("products") || [];
    products = products.filter((p) => p.id !== id);
    store.set("products", products);
    return true;
});

// Offers
ipcMain.handle("offers:getAll", () => store.get("offers") || []);
ipcMain.handle("offers:create", (_e, data: Draft<Offer>) => {
    const offers = store.get("offers") || [];
    const newOffer = validateOffer(
        { id: `off-${Date.now()}`, created_at: Date.now(), ...data },
        offers,
        (store.get("clients") || []).map((c) => c.id),
    );
    offers.unshift(newOffer);
    store.set("offers", offers);
    return newOffer;
});
ipcMain.handle("offers:update", (_e, id: string, data: Draft<Offer>) => {
    const offers = store.get("offers") || [];
    const idx = offers.findIndex((o) => o.id === id);
    if (idx !== -1) {
        const merged = validateOffer(
            { ...offers[idx], ...data, id },
            offers,
            (store.get("clients") || []).map((c) => c.id),
        );
        offers[idx] = merged;
        store.set("offers", offers);
        return offers[idx];
    }
    return null;
});
ipcMain.handle("offers:delete", (_e, id: string) => {
    store.set("offers", (store.get("offers") || []).filter((o) => o.id !== id));
    return true;
});
ipcMain.handle("offers:convert", (_e, id: string) => {
    const offers = store.get("offers") || [];
    const offer = offers.find((o) => o.id === id);
    if (!offer) return null;

    const invoices = store.get("invoices") || [];
    const company = store.get("company") || {};
    const nextNumber = getNextInvoiceNumber({ company, invoices });
    advanceInvoiceNumberCounter(company, nextNumber);
    store.set("company", company);
    const issueDate = localDocumentDate();

    const newInvoice: Invoice = {
        id: `inv-${Date.now()}`,
        invoice_number: nextNumber,
        client_id: offer.client_id,
        issue_date: issueDate,
        due_date: dueDateFor(issueDate, offer.payment_terms, company),
        status: "draft",
        ...(offer.price_mode === "gross" ? { price_mode: "gross" as const } : {}),
        items: offer.items || [],
        subtotal: offer.subtotal || 0,
        total_vat: offer.total_vat || 0,
        total_gross: offer.total_gross || 0,
        notes: offer.notes || "",
        payment_terms: offer.payment_terms || "",
        ...(offer.intro_text === "" ? { intro_text: "" } : {}),
        ...(offer.purchase_order_ref ? { purchase_order_ref: offer.purchase_order_ref } : {}),
        ...(offer.project_ref ? { project_ref: offer.project_ref } : {}),
        ...(offer.contract_ref ? { contract_ref: offer.contract_ref } : {}),
        ...(offer.buyer_reference ? { buyer_reference: offer.buyer_reference } : {}),
        created_at: Date.now(),
    };
    invoices.unshift(newInvoice);
    store.set("invoices", invoices);

    offer.status = "converted";
    store.set("offers", offers);
    return newInvoice;
});

// Expenses
ipcMain.handle("expenses:getAll", () => store.get("expenses") || []);
ipcMain.handle("expenses:create", (_e, data: Draft<Expense>) => {
    const expenses = store.get("expenses") || [];
    assertVatRate(data?.vat_rate);
    const newExpense: Expense = { ...data, id: `exp-${randomUUID()}` };
    validateProjectExpense(newExpense, store.getAll());
    expenses.unshift(newExpense);
    store.set("expenses", expenses);
    return newExpense;
});
ipcMain.handle("expenses:update", (_e, id: string, data: Draft<Expense>) => {
    const expenses = store.get("expenses") || [];
    const idx = expenses.findIndex((e) => e.id === id);
    assertVatRate(data?.vat_rate);
    if (idx !== -1) {
        expenses[idx] = { ...expenses[idx], ...data, id };
        validateProjectExpense(expenses[idx], store.getAll());
        store.set("expenses", expenses);
        return expenses[idx];
    }
    return null;
});
ipcMain.handle("expenses:delete", (_e, id: string) => {
    let expenses = store.get("expenses") || [];
    expenses = expenses.filter((e) => e.id !== id);
    store.set("expenses", expenses);
    return true;
});

// AI & Cloud Integration (Local Ollama & Cloud OpenAI / Anthropic Claude)
ipcMain.handle("ai:getSettings", () => store.getAiSettings());
ipcMain.handle("ai:saveSettings", (_e, settings: Partial<AiSettings>) => store.saveAiSettings(settings));
ipcMain.handle("ai:checkOllama", (_e, host?: string) => {
    const settings = store.getAiSettings();
    const effectiveHost = host || settings.ollama_host;
    return checkOllama(effectiveHost, settings.selected_tier || settings.ollama_model);
});
ipcMain.handle("ai:getInstalledTiers", async () => {
    const host = store.getAiSettings().ollama_host || "http://localhost:11434";
    const status = await checkOllama(host);
    return status.installedTiers;
});
ipcMain.handle("ai:setActiveTier", (_e, tierId: ModelTierId) => {
    if (!RECHLY_MODEL_FAMILY[tierId]) {
        throw new Error(T('Ungültige Modellstufe: {0}', [tierId]));
    }
    const tier = RECHLY_MODEL_FAMILY[tierId];
    store.saveAiSettings({
        selected_tier: tierId,
        ollama_model: tier.modelIdentifier,
        featured_model: tier.modelIdentifier,
        hf_url: tier.hfUrl,
    });
    return true;
});
ipcMain.handle("ai:deleteModel", async (_e, modelIdentifier: string) => {
    const host = store.getAiSettings().ollama_host || "http://localhost:11434";
    return deleteOllamaModel(host, modelIdentifier);
});
ipcMain.handle("ai:testOpenAi", (_e, key: string, model?: string) => testOpenAi(key, model));
ipcMain.handle("ai:testAnthropic", (_e, key: string, model?: string) => testAnthropic(key, model));
ipcMain.handle(
    "ai:parseDraft",
    (_e, prompt: string, clients: Pick<Client, "id" | "name">[], isSmallBusiness: boolean) => {
        const aiSettings = { ...store.getAiSettings() };
        // Cloud providers receive invoice text and client names; only use them after an explicit opt-in.
        const cloudBlocked = store.get("onboarding")?.cloud_ai_opt_in === false;
        if (cloudBlocked && aiSettings.active_provider !== "ollama") {
            aiSettings.active_provider = "ollama";
        }
        return parseInvoiceDraft(prompt, clients, isSmallBusiness, aiSettings);
    }
);

// First-run setup assistant
ipcMain.handle("app:getInfo", (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    vaultPath: store.getVaultPath(),
}));
ipcMain.handle("setup:getSystemProfile", () => getSystemProfile());
ipcMain.handle("setup:detectOllama", () => detectOllama());
ipcMain.handle("setup:launchOllama", () => launchOllama());
ipcMain.handle("ai:pullModel", async (event, host?: string, model?: string) => {
    ollamaPullInFlight = true;
    try {
        return await pullOllamaModel(host, model, (progress) => {
            if (!event.sender.isDestroyed()) event.sender.send("ai:pullProgress", progress);
        });
    } finally {
        ollamaPullInFlight = false;
    }
});
ipcMain.handle("onboarding:setCloudOptIn", (_e, allowed: boolean) => {
    const current = store.get("onboarding");
    if (current) store.set("onboarding", { ...current, cloud_ai_opt_in: Boolean(allowed) });
    return store.get("onboarding");
});
ipcMain.handle("onboarding:complete", (_e, req: CompleteOnboardingRequest): OnboardingState => {
    if (req.remove_sample_data) {
        store.set("invoices", (store.get("invoices") || []).filter((i) => !SAMPLE_IDS.invoices.includes(i.id)));
        store.set("clients", (store.get("clients") || []).filter((c) => !SAMPLE_IDS.clients.includes(c.id)));
        store.set("expenses", (store.get("expenses") || []).filter((e) => !SAMPLE_IDS.expenses.includes(e.id)));
    }
    const now = new Date().toISOString();
    const state: OnboardingState = {
        completed_at: now,
        storage_consent_at: now,
        cloud_ai_opt_in: Boolean(req.cloud_ai_opt_in),
    };
    store.set("onboarding", state);
    return state;
});

// ─── Languages (interface + printed documents) ───────────────────────────────
// Read synchronously by the preload script so the first paint is already in the right language.
ipcMain.on("i18n:get", (event) => {
    event.returnValue = activeLanguages();
});
ipcMain.handle("i18n:set", (_e, patch: unknown) => {
    const before = activeLanguages();
    const next = saveLanguageSettings(patch);
    if (next.ui !== before.ui) {
        buildMenu();
        updateWindowTitle();
    }
    return next;
});

// Native Exports
ipcMain.handle("invoice:paymentQr", async (_e, invoiceId: unknown, noticeNumber?: unknown) => {
    if (typeof invoiceId !== "string") throw new Error(T("Ungültige Rechnung."));
    const invoice = (store.get("invoices") || []).find(row => row.id === invoiceId);
    if (!invoice) throw new Error(T("Rechnung nicht gefunden."));
    if (typeof noticeNumber === "string") {
        const notice = (invoice.dunning_notices || []).find(n => n.notice_number === noticeNumber);
        if (!notice) throw new Error(T("Mahnung nicht gefunden."));
        return dunningPaymentQr(invoice, store.get("company") || {}, notice);
    }
    return invoicePaymentQr(invoice, store.get("company") || {});
});
async function renderMainWindowPdfBuffer(): Promise<Buffer> {
    if (!mainWindow) throw new Error(T("Hauptfenster nicht verfügbar."));
    // Temporarily switch the window backdrop to white so @page margins do not inherit #f8fafc.
    mainWindow.setBackgroundColor("#ffffff");
    try {
        return await mainWindow.webContents.printToPDF({
            printBackground: true,
            pageSize: "A4",
            preferCSSPageSize: true,
        });
    } finally {
        if (!mainWindow.isDestroyed()) {
            mainWindow.setBackgroundColor("#f8fafc");
        }
    }
}

ipcMain.handle("export:pdf", async (_e, invoiceId: string, noticeNumber?: unknown): Promise<ExportResult> => {
    if (!mainWindow) return { success: false };
    const inv = (store.get("invoices") || []).find((i) => i.id === invoiceId);
    const offer = inv ? undefined : (store.get("offers") || []).find((o) => o.id === invoiceId);
    const notice = inv && typeof noticeNumber === "string" ? (inv.dunning_notices || []).find((n) => n.notice_number === noticeNumber) : undefined;
    const filename = notice
        ? `${notice.notice_number}_${inv?.invoice_number || DT("Rechnung")}.pdf`.replace(/[\\/:*?"<>|]/g, "-")
        : offer
        ? DT('Angebot_{0}.pdf', [offer.offer_number || offer.id])
        : `${inv?.invoice_number || DT("Rechnung")}.pdf`;

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: notice ? T("Mahnung als PDF speichern") : offer ? T("Angebot als PDF speichern") : T("Rechnung als PDF speichern"),
        defaultPath: filename,
        filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (canceled || !filePath) return { success: false };

    const data = await renderMainWindowPdfBuffer();
    fs.writeFileSync(filePath, data);
    shell.showItemInFolder(filePath);
    return { success: true, filePath };
});

/**
 * "Per E-Mail senden": saves the invoice PDF (the preview that is open), shows it
 * in Finder/Explorer and opens a new message in the default mail program with the
 * client's address, subject and text. A mailto: link cannot carry the PDF, so the
 * user attaches the saved file. Only the invoice id comes from the renderer; the
 * link is built here from stored data and must be a mailto: URL.
 */
ipcMain.handle("export:email", async (_e, invoiceId: unknown): Promise<ExportResult & { mailOpened?: boolean; hasRecipient?: boolean }> => {
    if (!mainWindow) return { success: false };
    if (typeof invoiceId !== "string") return { success: false, error: T("Rechnung nicht gefunden") };
    const inv = (store.get("invoices") || []).find((i) => i.id === invoiceId);
    if (!inv) return { success: false, error: T("Rechnung nicht gefunden") };
    const company: Company = store.get("company") || {};
    const client = (store.get("clients") || []).find((c) => c.id === inv.client_id);

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: T("PDF für die E-Mail speichern"),
        defaultPath: `${inv.invoice_number || DT("Rechnung")}.pdf`.replace(/[\\/:*?"<>|]/g, "-"),
        filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (canceled || !filePath) return { success: false };

    const data = await renderMainWindowPdfBuffer();
    fs.writeFileSync(filePath, data);
    shell.showItemInFolder(filePath);

    const { subject, body } = invoiceMailContent(inv, company, client, computeDuePayableAmount(inv));
    const url = buildMailtoUrl({ to: client?.email, subject, body });
    let mailOpened = false;
    if (isMailtoUrl(url)) {
        try {
            await shell.openExternal(url);
            mailOpened = true;
        } catch {
            mailOpened = false;
        }
    }
    return { success: true, filePath, mailOpened, hasRecipient: url.startsWith("mailto:?") === false };
});

ipcMain.handle("export:zugferd", async (_e, invoiceId: string): Promise<ExportResult> => {
    if (!mainWindow) return { success: false };
    const invoices = store.get("invoices") || [];
    const clients = store.get("clients") || [];
    const company: Company = store.get("company") || {};

    const inv = invoices.find((i) => i.id === invoiceId);
    if (!inv) return { success: false, error: T("Rechnung nicht gefunden") };
    const sellerWarning = eInvoiceSellerIdentifierWarning(company);
    if (sellerWarning) return { success: false, error: sellerWarning };
    const client: Partial<Client> = clients.find((c) => c.id === inv.client_id) || { name: "Kunde" };
    const reverseChargeWarning = eInvoiceReverseChargeWarning(inv, company, client);
    if (reverseChargeWarning) return { success: false, error: T(reverseChargeWarning) };
    const zeroVatWarning = eInvoiceZeroVatWarning(inv, company, client);
    if (zeroVatWarning) return { success: false, error: T(zeroVatWarning) };

    const filename = T('ZUGFeRD_{0}.pdf', [inv.invoice_number || inv.id]);
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: T("ZUGFeRD 2.3 PDF speichern"),
        defaultPath: filename,
        filters: [{ name: "ZUGFeRD PDF", extensions: ["pdf"] }],
    });
    if (canceled || !filePath) return { success: false };

    const basePdf = await renderMainWindowPdfBuffer();
    const xml = generateZugferdXML(inv, company, client);
    const zugferdPdf = await createZugferdPdf(basePdf, xml, {
        invoiceNumber: inv.invoice_number || inv.id,
        sellerName: company.name || "Rechly Desktop",
        issueDate: inv.issue_date,
    });
    fs.writeFileSync(filePath, zugferdPdf);
    shell.showItemInFolder(filePath);
    return { success: true, filePath };
});

ipcMain.handle("export:xrechnung", async (_e, invoiceId: string): Promise<ExportResult> => {
    if (!mainWindow) return { success: false };
    const invoices = store.get("invoices") || [];
    const clients = store.get("clients") || [];
    const company: Company = store.get("company") || {};

    const inv = invoices.find((i) => i.id === invoiceId);
    if (!inv) return { success: false, error: T("Rechnung nicht gefunden") };
    const sellerWarning = eInvoiceSellerIdentifierWarning(company);
    if (sellerWarning) return { success: false, error: sellerWarning };
    const client: Partial<Client> = clients.find((c) => c.id === inv.client_id) || { name: "Kunde" };
    const reverseChargeWarning = eInvoiceReverseChargeWarning(inv, company, client);
    if (reverseChargeWarning) return { success: false, error: T(reverseChargeWarning) };
    const zeroVatWarning = eInvoiceZeroVatWarning(inv, company, client);
    if (zeroVatWarning) return { success: false, error: T(zeroVatWarning) };

    const xml = generateXRechnungXML(inv, company, client);
    const filename = T('XRechnung_{0}.xml', [inv.invoice_number]);

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: T("XRechnung 3.0 XML speichern"),
        defaultPath: filename,
        filters: [{ name: "XML", extensions: ["xml"] }],
    });
    if (canceled || !filePath) return { success: false };

    fs.writeFileSync(filePath, xml, "utf8");
    shell.showItemInFolder(filePath);
    return { success: true, filePath };
});

ipcMain.handle("export:datev", exportDatevHandler);

// ─── Migration & Portable Web ⇄ Desktop Backup ("Move to Rechly") ───────────
ipcMain.handle("migration:getConfig", () => ({
    sources: MIGRATION_SOURCES,
    fieldDefinitions: {
        clients: CLIENT_FIELD_DEFINITIONS,
        products: PRODUCT_FIELD_DEFINITIONS,
        invoices: INVOICE_FIELD_DEFINITIONS,
        expenses: EXPENSE_FIELD_DEFINITIONS,
    },
}));

ipcMain.handle("migration:parseCsv", (_e, payload: { fileName: string; buffer: Uint8Array | ArrayBuffer }) => {
    const csvText = decodeFileBuffer(payload.buffer);
    const parsedCsv = parseCsvTextToRows(csvText);
    const mapping = autoDetectColumnMapping(parsedCsv.headers, parsedCsv.detectedEntityType);
    return {
        fileName: payload.fileName,
        headers: parsedCsv.headers,
        rows: parsedCsv.rows,
        detectedSource: parsedCsv.detectedSource,
        entityType: parsedCsv.detectedEntityType,
        mapping,
    };
});

ipcMain.handle("migration:parseJsonBackup", (_e, payload: { fileName: string; buffer: Uint8Array | ArrayBuffer }) => {
    const text = decodeFileBuffer(payload.buffer);
    const parsed = JSON.parse(text) as RechlyBackupBundle;
    if (
        parsed &&
        (parsed.rechlyBackupVersion ||
            Array.isArray(parsed.clients) ||
            Array.isArray(parsed.invoices))
    ) {
        return { valid: true, bundle: parsed };
    }
    return { valid: false };
});

ipcMain.handle(
    "migration:autoMapColumns",
    (_e, headers: string[], entityType: Exclude<MigrationEntityType, "full_backup">) =>
        autoDetectColumnMapping(headers, entityType),
);

ipcMain.handle(
    "migration:computePreview",
    (
        _e,
        payload: {
            csvFiles: Array<{
                entityType: Exclude<MigrationEntityType, "full_backup">;
                rows: Record<string, string>[];
                mapping: Record<string, string>;
            }>;
            eInvoices: ParsedMigrationEInvoice[];
            eInvoiceMode: "outgoing" | "incoming";
            backupBundle: RechlyBackupBundle | null;
        },
    ) => {
        const clients: NormalizedMigrationClient[] = [];
        const invalidClientRows: InvalidClientRow[] = [];
        const invalidInvoiceRows: InvalidInvoiceRow[] = [];
        const products: NormalizedMigrationProduct[] = [];
        const invoices: NormalizedMigrationInvoice[] = [];
        const expenses: NormalizedMigrationExpense[] = [];

        for (const csv of payload.csvFiles || []) {
            if (csv.entityType === "clients") {
                const mapped = mapRowsToClientsWithIssues(csv.rows, csv.mapping);
                clients.push(...mapped.clients);
                invalidClientRows.push(...mapped.invalidRows);
            } else if (csv.entityType === "products") {
                products.push(...mapRowsToProducts(csv.rows, csv.mapping));
            } else if (csv.entityType === "invoices") {
                const mapped = mapRowsToInvoicesWithIssues(csv.rows, csv.mapping);
                invoices.push(...mapped.invoices);
                invalidInvoiceRows.push(...mapped.invalidRows);
            } else if (csv.entityType === "expenses") {
                expenses.push(...mapRowsToExpenses(csv.rows, csv.mapping));
            }
        }

        for (const einv of payload.eInvoices || []) {
            if (payload.eInvoiceMode === "outgoing") {
                if (einv.buyer?.name && einv.buyer.name !== "Unbekannt") {
                    clients.push(einv.buyer);
                }
                invoices.push({
                    invoice_number: einv.invoiceNumber,
                    issue_date: einv.issueDate,
                    due_date: einv.dueDate,
                    status: "paid",
                    client_name: einv.buyer?.name || T("Importierter Kunde"),
                    client_email: einv.buyer?.email,
                    client_address: einv.buyer?.address_line1,
                    client_postal_code: einv.buyer?.postal_code,
                    client_city: einv.buyer?.city,
                    client_country: einv.buyer?.country,
                    client_vat_id: einv.buyer?.vat_id,
                    client_leitweg_id: einv.buyer?.leitweg_id,
                    subtotal: einv.subtotal,
                    total_vat: einv.totalVat,
                    total_gross: einv.totalGross,
                    items: einv.items,
                });
            } else {
                const desc =
                    einv.items.map((i) => i.description).join(", ") ||
                    T('Rechnung {0}', [einv.invoiceNumber]);
                expenses.push({
                    date: einv.issueDate,
                    vendor_name: einv.seller?.name || T("Lieferant"),
                    description: desc.slice(0, 240),
                    category: normalizeExpenseCategory("", desc),
                    amount_net: einv.subtotal,
                    vat_rate_percent: einv.taxRatePercent,
                    vat_amount: einv.totalVat,
                    amount_gross: einv.totalGross,
                    payment_method: "bank_transfer",
                    invoice_number: einv.invoiceNumber,
                });
            }
        }

        const backupBundle = payload.backupBundle;
        if (backupBundle) {
            if (Array.isArray(backupBundle.clients)) clients.push(...backupBundle.clients);
            if (Array.isArray(backupBundle.products)) products.push(...backupBundle.products);
            if (Array.isArray(backupBundle.invoices)) invoices.push(...backupBundle.invoices);
            if (Array.isArray(backupBundle.expenses)) expenses.push(...backupBundle.expenses);
        }

        const offersCount = backupBundle?.offers?.length || 0;
        const hasCompany = Boolean(backupBundle?.company && (backupBundle.company as any).name);

        return {
            clients,
            invalidClientRows,
            invalidInvoiceRows,
            products,
            invoices,
            expenses,
            offersCount,
            hasCompany,
            totalItems:
                clients.length +
                products.length +
                invoices.length +
                expenses.length +
                offersCount,
        };
    },
);

ipcMain.handle(
    "migration:parseEInvoice",
    (_e, files: Array<{ fileName: string; buffer: Uint8Array | ArrayBuffer }>) => {
        const parsedInvoices: ParsedMigrationEInvoice[] = [];
        const failedFiles: Array<{ fileName: string; reason: string }> = [];

        for (const file of files || []) {
            const name = file.fileName || T("Unbekannt");
            const lower = name.toLowerCase();
            try {
                const buf = Buffer.from(
                    file.buffer instanceof Uint8Array
                        ? file.buffer
                        : new Uint8Array(file.buffer),
                );
                let xmlContent: string | null = null;

                if (lower.endsWith(".pdf")) {
                    xmlContent = extractXmlFromPdf(buf);
                    if (!xmlContent) {
                        failedFiles.push({
                            fileName: name,
                            reason: T("Keine eingebettete ZUGFeRD / Factur-X XML-Struktur in dieser PDF gefunden."),
                        });
                        continue;
                    }
                } else {
                    xmlContent = buf.toString("utf8");
                }

                const parsed = parseEInvoiceXmlForMigration(xmlContent);
                if (!parsed) {
                    failedFiles.push({
                        fileName: name,
                        reason: T("XML ist keine gültige XRechnung (UBL / CII)."),
                    });
                    continue;
                }

                parsedInvoices.push(parsed);
            } catch {
                failedFiles.push({
                    fileName: name,
                    reason: T("Datei konnte nicht gelesen werden."),
                });
            }
        }

        return { invoices: parsedInvoices, failedFiles };
    },
);

ipcMain.handle("migration:exportBackupJson", async (): Promise<ExportResult> => {
    if (!mainWindow) return { success: false };
    const bundle = createRechlyBackupBundle(store.getAll());
    const dateStamp = localIsoDate();

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: T("Rechly Komplett-Backup (.json) speichern"),
        defaultPath: T('rechly-backup-{0}.json', [dateStamp]),
        filters: [{ name: T("Rechly Backup JSON"), extensions: ["json"] }],
    });

    if (canceled || !filePath) return { success: false };

    fs.writeFileSync(filePath, JSON.stringify(bundle, null, 2), "utf8");
    shell.showItemInFolder(filePath);
    return { success: true, filePath };
});

ipcMain.handle(
    "migration:downloadSampleCsv",
    async (_e, entityType: Exclude<MigrationEntityType, "full_backup">): Promise<ExportResult> => {
        if (!mainWindow) return { success: false };
        const csvContent = "\uFEFF" + generateSampleCsvTemplate(entityType);

        const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
            title: T('Muster-CSV ({0}) speichern', [entityType]),
            defaultPath: T('rechly-muster-{0}.csv', [entityType]),
            filters: [{ name: T("CSV-Datei"), extensions: ["csv"] }],
        });

        if (canceled || !filePath) return { success: false };

        fs.writeFileSync(filePath, csvContent, "utf8");
        shell.showItemInFolder(filePath);
        return { success: true, filePath };
    },
);

ipcMain.handle(
    "migration:import",
    (_e, payload: MigrationImportPayload): MigrationImportResult => {
        return store.transaction((draft) => {
            const { result, updatedStore } = executeMigrationImport(draft, payload);
            draft.company = updatedStore.company;
            draft.clients = updatedStore.clients;
            draft.products = updatedStore.products;
            draft.invoices = updatedStore.invoices;
            draft.offers = updatedStore.offers;
            draft.expenses = updatedStore.expenses;
            return result;
        });
    },
);
ipcMain.handle("updater:check", async (): Promise<AppUpdateInfo> => {
    return checkGitHubReleaseUpdate(app.getVersion());
});
ipcMain.handle("updater:download", async (_e, downloadUrl: string) => {
    return downloadUpdateAsset(downloadUrl, (progress) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send("updater:progress", progress);
        }
    });
});
ipcMain.handle("updater:install", async (_e, targetPath?: string) => {
    return installDownloadedUpdate(targetPath);
});
ipcMain.handle("backup:export", (_e, password: string) => exportBackupHandler(password));

ipcMain.handle("storage:info", () => storageFailure
    ? {error: storageFailure, databasePath: store.getVaultPath()}
    : store.getInfo());
ipcMain.handle("backup:select", async () => {
    if (!mainWindow) return null;
    const {canceled, filePaths} = await dialog.showOpenDialog(mainWindow, {
        title: T("Rechly-Sicherung auswählen"),
        filters: [{name: T("Rechly-Sicherung"), extensions: ["rechly-backup", "json", "sqlite"]}],
        properties: ["openFile"],
    });
    if (canceled || !filePaths[0]) return null;
    return {...backupSelection.select(filePaths[0], file => store.readSnapshot(file)), name: path.basename(filePaths[0])};
});
ipcMain.handle("backup:preview", async (_e, token: unknown, password: string) => {
    backupInFlight++;
    try {
        return await backupSelection.preview(token, password);
    } finally {
        backupInFlight--;
    }
});
ipcMain.handle("backup:restore", (_e, token: unknown) => {
    // Restore acts strictly on the active company via the delegating store.
    backupInFlight++;
    try {
        const data = backupSelection.take(token);
        if (storageFailure) store.recover(data); else store.restore(data);
        storageFailure = "";
        backupSelection.clear();
        return {success: true};
    } finally {
        backupInFlight--;
    }
});

/** "Ordner öffnen": the active company's data folder (never a path from the renderer). */
ipcMain.handle("storage:openDataFolder", async () => {
    const folder = path.dirname(store.getVaultPath());
    if (!fs.existsSync(folder)) throw new Error(T("Der Datenordner wurde nicht gefunden."));
    const error = await shell.openPath(folder);
    if (error) throw new Error(T("Der Ordner konnte nicht geöffnet werden: {0}", [error]));
    return true;
});

/** Second folder for copies of the recovery snapshots; always picked in the system dialog. */
ipcMain.handle("storage:chooseCopyFolder", async () => {
    if (!mainWindow) return false;
    const {canceled, filePaths} = await dialog.showOpenDialog(mainWindow, {
        title: T("Ordner für die Kopien auswählen"),
        properties: ["openDirectory", "createDirectory"],
    });
    if (canceled || !filePaths[0]) return false;
    await store.copies.choose(filePaths[0]);
    return true;
});
ipcMain.handle("storage:removeCopyFolder", () => store.copies.remove());
ipcMain.handle("storage:copiesIdle", () => store.copies.idle());

ipcMain.handle("storage:relaunch", () => { store.close(); app.relaunch(); app.exit(0); });

// Appearance chosen in the page: native controls (menus, scroll bars, date pickers) follow it,
// and the next start opens in it from the first frame.
ipcMain.handle("appearance:set", (_e, value: unknown) => {
    const appearance: Appearance = normalizeAppearance(value);
    nativeTheme.themeSource = appearance;
    saveWindowPrefs(app.getPath("userData"), { appearance });
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setBackgroundColor(windowBackground(appearance, nativeTheme.shouldUseDarkColors));
    return appearance;
});

// Native menu for a right-click on a table row. The page sends the labels of the row's own
// buttons and gets back which one was chosen (-1: none); the action itself runs in the page.
ipcMain.handle("menu:popup", (event, raw: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const items = (Array.isArray(raw) ? raw : []).slice(0, 30);
    if (!window || !items.length) return -1;
    return new Promise<number>((resolve) => {
        const template: MenuItemConstructorOptions[] = [];
        items.forEach((item, index) => {
            const entry = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
            const label = typeof entry.label === "string" ? entry.label.slice(0, 120) : "";
            if (!label) return;
            if (entry.separatorBefore === true && template.length) template.push({ type: "separator" });
            template.push({ label, click: () => resolve(index) });
        });
        if (!template.length) { resolve(-1); return; }
        // Depending on the system the menu reports "closed" before or after the click arrives:
        // a click answers at once, closing without a choice answers a moment later.
        Menu.buildFromTemplate(template).popup({ window, callback: () => setTimeout(() => resolve(-1), 200) });
    });
});

ipcMain.handle("native:print", () => {
    mainWindow?.webContents.print();
});

// App Lifecycle
app.on("second-instance", () => {
    if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
    } else if (app.isReady()) {
        createWindow();
    }
});
app.whenReady().then(() => {
    const appIconPath = getAppIconPath();
    if (process.platform === "darwin" && appIconPath) {
        try {
            app.setAboutPanelOptions({
                applicationName: "Rechly Desktop",
                applicationVersion: app.getVersion(),
                copyright: "© Rechly — AGPL-3.0",
                iconPath: appIconPath,
            });
            app.dock?.setIcon(appIconPath);
        } catch {
            // Headless or restricted display environments may not support Dock icon updates.
        }
    }
    loadLanguageSettings();
    try { store.initialize(); }
    catch (error) { storageFailure = error instanceof Error ? error.message : String(error); }
    buildMenu();
    createWindow();
    updateWindowTitle();
    if (storageFailure) return;
    startReminderTimer();
    app.once("before-quit", () => { if (reminderTimer) clearInterval(reminderTimer); });

    // Non-intrusive background update check after window displays
    setTimeout(async () => {
        try {
            const update = await checkGitHubReleaseUpdate(app.getVersion());
            if (update.available && mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send("updater:status", update);
            }
        } catch {
            // Background check fails silently
        }
    }, 4000);

});

app.on("activate", () => {
    if (app.isReady() && BrowserWindow.getAllWindows().length === 0) createWindow();
});
app.on("will-quit", () => store.close());
// The last event: the database is closed and the windows are gone. A drive that does not answer
// would still keep the process alive, and with it the lock against a second start. The next tick
// lets the other quit listeners finish first: the updater starts a waiting update in one of them.
app.on("quit", () => process.nextTick(() => {
    if (copiesInProgress()) process.kill(process.pid, "SIGKILL");
}));

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
});
