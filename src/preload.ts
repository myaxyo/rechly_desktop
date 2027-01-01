import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type {
    AiSettings,
    AppUpdateInfo,
    AppUpdateProgress,
    Client,
    Company,
    CompaniesState,
    CompanyDeleteInfo,
    CompanyDeleteResult,
    CompanyProfile,
    CompanySwitchResult,
    Draft,
    Expense,
    CompleteOnboardingRequest,
    Invoice,
    InvoiceTemplate,
    ModelTierId,
    Offer,
    OllamaPullProgress,
    Product,
    SystemProfile,
} from "./types";

const api = {
    getWork: () => ipcRenderer.invoke("work:get"),
    saveTime: (record: unknown) => ipcRenderer.invoke("work:save",record),
    deleteTime: (id: string) => ipcRenderer.invoke("work:delete",id),
    startTimer: (record: unknown) => ipcRenderer.invoke("work:start",record),
    stopTimer: (minutes: number) => ipcRenderer.invoke("work:stop",minutes),
    cancelTimer: () => ipcRenderer.invoke("work:cancel"),
    invoiceTime: (record: unknown) => ipcRenderer.invoke("work:invoice",record),
    exportTime: () => ipcRenderer.invoke("work:export"),
    getCalendar: (from: string, to: string) => ipcRenderer.invoke("calendar:list", from, to),
    saveCalendarEvent: (record: unknown) => ipcRenderer.invoke("calendar:save", record),
    deleteCalendarEvent: (id: string, date?: string) => ipcRenderer.invoke("calendar:delete", id, date),
    exportCalendar: () => ipcRenderer.invoke("calendar:export"),
    importCalendar: () => ipcRenderer.invoke("calendar:import"),
    getBusiness: () => ipcRenderer.invoke("business:get"),
    saveBusiness: (key: import("./business").BusinessCollection, record: unknown) => ipcRenderer.invoke("business:save", key, record),
    deleteBusiness: (key: import("./business").BusinessCollection, id: string) => ipcRenderer.invoke("business:delete", key, id),
    exportDocument: (id: string, format: "pdf" | "txt") => ipcRenderer.invoke("business:export", id, format),
    isDesktop: true,
    platform: process.platform,

    // Languages: read once at startup (synchronously, so the first paint is translated).
    languages: ipcRenderer.sendSync("i18n:get") as { ui: "de" | "en"; document: "de" | "en" },
    setLanguages: (patch: { ui?: "de" | "en"; document?: "de" | "en" }): Promise<{ ui: "de" | "en"; document: "de" | "en" }> =>
        ipcRenderer.invoke("i18n:set", patch),

    // Firmen (multi-company)
    listCompanies: (): Promise<CompaniesState> => ipcRenderer.invoke("companies:list"),
    getActiveCompany: (): Promise<CompanyProfile> => ipcRenderer.invoke("companies:active"),
    createCompany: (name: string, force?: boolean): Promise<CompanySwitchResult & { profile: CompanyProfile }> =>
        ipcRenderer.invoke("companies:create", name, force),
    renameCompany: (id: string, name: string): Promise<CompanyProfile> =>
        ipcRenderer.invoke("companies:rename", id, name),
    switchCompany: (id: string, force?: boolean): Promise<CompanySwitchResult> =>
        ipcRenderer.invoke("companies:switch", id, force),
    companyDeleteInfo: (id: string): Promise<CompanyDeleteInfo> =>
        ipcRenderer.invoke("companies:deleteInfo", id),
    deleteCompany: (id: string, typedName: string): Promise<CompanyDeleteResult> =>
        ipcRenderer.invoke("companies:delete", id, typedName),

    // Store & Data
    getStore: () => ipcRenderer.invoke("store:get"),
    getCompany: () => ipcRenderer.invoke("company:get"),
    saveCompany: (data: Company) => ipcRenderer.invoke("company:save", data),

    // Invoices
    getInvoicePaymentQr: (id: string, noticeNumber?: string): Promise<string | null> =>
        ipcRenderer.invoke("invoice:paymentQr", id, noticeNumber),
    getNextInvoiceNumber: (): Promise<string> => ipcRenderer.invoke("invoices:getNextNumber"),
    getInvoices: () => ipcRenderer.invoke("invoices:getAll"),
    createInvoice: (data: Draft<Invoice> & { with_skonto?: boolean }) => ipcRenderer.invoke("invoices:create", data),
    updateInvoice: (id: string, data: Draft<Invoice> & { with_skonto?: boolean }) =>
        ipcRenderer.invoke("invoices:update", id, data),
    deleteInvoice: (id: string) => ipcRenderer.invoke("invoices:delete", id),
    createDunningNotice: (id: string, input: { fee?: number; notes?: string }) =>
        ipcRenderer.invoke("invoices:createDunningNotice", id, input),

    // Invoice Templates
    getInvoiceTemplates: (): Promise<InvoiceTemplate[]> => ipcRenderer.invoke("invoiceTemplates:getAll"),
    saveInvoiceTemplate: (data: InvoiceTemplate): Promise<InvoiceTemplate> => ipcRenderer.invoke("invoiceTemplates:save", data),
    deleteInvoiceTemplate: (id: string): Promise<boolean> => ipcRenderer.invoke("invoiceTemplates:delete", id),

    // Clients
    getClients: () => ipcRenderer.invoke("clients:getAll"),
    /** Next free customer number, or "" without an automatic range. */
    getNextCustomerNumber: (): Promise<string> => ipcRenderer.invoke("clients:getNextNumber"),
    assignCustomerNumbers: (): Promise<number> => ipcRenderer.invoke("clients:assignNumbers"),
    createClient: (data: Draft<Client>) => ipcRenderer.invoke("clients:create", data),
    updateClient: (id: string, data: Draft<Client>) =>
        ipcRenderer.invoke("clients:update", id, data),
    deleteClient: (id: string) => ipcRenderer.invoke("clients:delete", id),

    // Products
    getProducts: () => ipcRenderer.invoke("products:getAll"),
    createProduct: (data: Draft<Product>) => ipcRenderer.invoke("products:create", data),
    updateProduct: (id: string, data: Draft<Product>) =>
        ipcRenderer.invoke("products:update", id, data),
    deleteProduct: (id: string) => ipcRenderer.invoke("products:delete", id),

    // Offers
    getOffers: () => ipcRenderer.invoke("offers:getAll"),
    createOffer: (data: Draft<Offer>) => ipcRenderer.invoke("offers:create", data),
    updateOffer: (id: string, data: Draft<Offer>) =>
        ipcRenderer.invoke("offers:update", id, data),
    convertOffer: (id: string) => ipcRenderer.invoke("offers:convert", id),
    deleteOffer: (id: string) => ipcRenderer.invoke("offers:delete", id),

    // Expenses
    getExpenses: () => ipcRenderer.invoke("expenses:getAll"),
    createExpense: (data: Draft<Expense>) => ipcRenderer.invoke("expenses:create", data),
    updateExpense: (id: string, data: Draft<Expense>) =>
        ipcRenderer.invoke("expenses:update", id, data),
    deleteExpense: (id: string) => ipcRenderer.invoke("expenses:delete", id),

    // AI & Integrations (Ollama, OpenAI, Claude)
    getAiSettings: () => ipcRenderer.invoke("ai:getSettings"),
    saveAiSettings: (settings: Partial<AiSettings>) =>
        ipcRenderer.invoke("ai:saveSettings", settings),
    checkOllama: (host?: string) => ipcRenderer.invoke("ai:checkOllama", host),
    testOpenAi: (key: string, model?: string) => ipcRenderer.invoke("ai:testOpenAi", key, model),
    testAnthropic: (key: string, model?: string) =>
        ipcRenderer.invoke("ai:testAnthropic", key, model),
    parseInvoiceDraft: (
        prompt: string,
        clients: Pick<Client, "id" | "name">[],
        isSmallBusiness: boolean
    ) => ipcRenderer.invoke("ai:parseDraft", prompt, clients, isSmallBusiness),

    // First-run setup assistant & Hardware
    getAppInfo: () => ipcRenderer.invoke("app:getInfo"),
    getSystemProfile: (): Promise<SystemProfile> => ipcRenderer.invoke("setup:getSystemProfile"),
    detectOllama: () => ipcRenderer.invoke("setup:detectOllama"),
    launchOllama: () => ipcRenderer.invoke("setup:launchOllama"),
    getInstalledTiers: (): Promise<Record<ModelTierId, boolean>> => ipcRenderer.invoke("ai:getInstalledTiers"),
    setActiveTier: (tierId: ModelTierId): Promise<boolean> => ipcRenderer.invoke("ai:setActiveTier", tierId),
    deleteModel: (modelIdentifier: string): Promise<{ success: boolean; error?: string }> =>
        ipcRenderer.invoke("ai:deleteModel", modelIdentifier),
    pullModel: (host?: string, model?: string) => ipcRenderer.invoke("ai:pullModel", host, model),
    onPullProgress: (callback: (progress: OllamaPullProgress) => void) => {
        const listener = (_e: IpcRendererEvent, progress: OllamaPullProgress) => callback(progress);
        ipcRenderer.on("ai:pullProgress", listener);
        return () => {
            ipcRenderer.removeListener("ai:pullProgress", listener);
        };
    },
    completeOnboarding: (req: CompleteOnboardingRequest) => ipcRenderer.invoke("onboarding:complete", req),
    setCloudAiOptIn: (allowed: boolean) => ipcRenderer.invoke("onboarding:setCloudOptIn", allowed),

    // Native Export Dialogs
    exportPdf: (invoiceId: string, noticeNumber?: string) => ipcRenderer.invoke("export:pdf", invoiceId, noticeNumber),
    exportZugferd: (invoiceId: string) => ipcRenderer.invoke("export:zugferd", invoiceId),
    emailInvoice: (invoiceId: string) => ipcRenderer.invoke("export:email", invoiceId),
    exportXRechnung: (invoiceId: string) => ipcRenderer.invoke("export:xrechnung", invoiceId),
    exportDatev: () => ipcRenderer.invoke("export:datev"),
    printPage: () => ipcRenderer.invoke("native:print"),

    // Backup & Restore
    exportBackup: (password: string) => ipcRenderer.invoke("backup:export", password),
    getStorageInfo: () => ipcRenderer.invoke("storage:info"),
    openDataFolder: (): Promise<boolean> => ipcRenderer.invoke("storage:openDataFolder"),
    chooseCopyFolder: (): Promise<boolean> => ipcRenderer.invoke("storage:chooseCopyFolder"),
    removeCopyFolder: (): Promise<void> => ipcRenderer.invoke("storage:removeCopyFolder"),
    /** Resolves when no copy to the second folder is running any more. */
    waitForCopies: (): Promise<void> => ipcRenderer.invoke("storage:copiesIdle"),
    selectBackup: () => ipcRenderer.invoke("backup:select"),
    previewBackup: (token: string, password: string) => ipcRenderer.invoke("backup:preview", token, password),
    restoreBackup: (token: string) => ipcRenderer.invoke("backup:restore", token),
    relaunchAfterRecovery: () => ipcRenderer.invoke("storage:relaunch"),
    /** Commands from the application menu ("new-invoice", "go:clients", "search", …). */
    onMenuCommand: (callback: (command: string) => void) => {
        const listener = (_event: unknown, command: string) => callback(command);
        ipcRenderer.on("menu:command", listener);
        return () => ipcRenderer.removeListener("menu:command", listener);
    },
    /** Native menu at the pointer; resolves with the index of the chosen entry or -1. */
    popupMenu: (items: Array<{ label: string; separatorBefore?: boolean }>): Promise<number> => ipcRenderer.invoke("menu:popup", items),
    /** Appearance of native controls and of the window before the page has loaded. */
    setAppearance: (mode: string): Promise<string> => ipcRenderer.invoke("appearance:set", mode),
    onBackupRequested: (callback: () => void) => {
        const listener = () => callback();
        ipcRenderer.on("backup:requestExport", listener);
        return () => ipcRenderer.removeListener("backup:requestExport", listener);
    },

    // In-App Auto-Updater
    checkForUpdates: (): Promise<AppUpdateInfo> => ipcRenderer.invoke("updater:check"),
    downloadUpdate: (downloadUrl: string): Promise<{ success: boolean; filePath?: string; error?: string }> =>
        ipcRenderer.invoke("updater:download", downloadUrl),
    installUpdate: (targetPath?: string): Promise<{ success: boolean; error?: string }> =>
        ipcRenderer.invoke("updater:install", targetPath),
    onUpdateStatus: (callback: (info: AppUpdateInfo) => void) => {
        const listener = (_e: any, info: AppUpdateInfo) => callback(info);
        ipcRenderer.on("updater:status", listener);
        return () => ipcRenderer.removeListener("updater:status", listener);
    },
    onUpdateProgress: (callback: (progress: AppUpdateProgress) => void) => {
        const listener = (_e: any, progress: AppUpdateProgress) => callback(progress);
        ipcRenderer.on("updater:progress", listener);
        return () => ipcRenderer.removeListener("updater:progress", listener);
    },

    // Move to Rechly — Data Migration & Web ⇄ Desktop Backup
    getMigrationConfig: () => ipcRenderer.invoke("migration:getConfig"),
    parseMigrationCsv: (payload: { fileName: string; buffer: Uint8Array | ArrayBuffer }) =>
        ipcRenderer.invoke("migration:parseCsv", payload),
    parseMigrationJsonBackup: (payload: { fileName: string; buffer: Uint8Array | ArrayBuffer }) =>
        ipcRenderer.invoke("migration:parseJsonBackup", payload),
    autoMapMigrationColumns: (
        headers: string[],
        entityType: "clients" | "products" | "invoices" | "expenses",
    ) => ipcRenderer.invoke("migration:autoMapColumns", headers, entityType),
    computeMigrationPreview: (payload: unknown) =>
        ipcRenderer.invoke("migration:computePreview", payload),
    parseMigrationEInvoices: (
        files: Array<{ fileName: string; buffer: Uint8Array | ArrayBuffer }>,
    ) => ipcRenderer.invoke("migration:parseEInvoice", files),
    exportRechlyBackupJson: () => ipcRenderer.invoke("migration:exportBackupJson"),
    downloadSampleCsv: (entityType: "clients" | "products" | "invoices" | "expenses") =>
        ipcRenderer.invoke("migration:downloadSampleCsv", entityType),
    executeMigrationImport: (payload: unknown) =>
        ipcRenderer.invoke("migration:import", payload),
};

/** Type of `window.rechly` in the renderer. */
export type RechlyApi = typeof api;

contextBridge.exposeInMainWorld("rechly", api);
