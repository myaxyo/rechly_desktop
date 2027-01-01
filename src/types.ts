import type { DeliveryLocation, EInvoiceData, PartyIdentifier } from "./identifiers";

/**
 * Shared data model for the Rechly SQLite store and portable backups.
 * Most fields are optional because historical records are partial and
 * records are created from partial form data in the renderer.
 */

export type { DeliveryLocation, EInvoiceData, PartyIdentifier };

export interface Company {
    name?: string;
    legal_form?: string;
    /** Managing director(s) of a GmbH/UG etc. (§ 35a GmbHG), printed in the footer; same field name as Rechly Web. */
    managing_directors?: string;
    /** Register number, e.g. "HRB 12345" (BT-30); same field name as Rechly Web. */
    commercial_register_number?: string;
    /** Register court, e.g. "Amtsgericht …" (BT-33); called registry_court in Rechly Web. */
    register_court?: string;
    address_line1?: string;
    postal_code?: string;
    city?: string;
    country?: string;
    email?: string;
    phone?: string;
    fax?: string;
    website?: string;
    vat_id?: string;
    tax_number?: string;
    bank_name?: string;
    bank_iban?: string;
    bank_bic?: string;
    /** Optional second bank account, printed in the PDF footer only (never in GiroCode or XML). */
    bank2_name?: string;
    bank2_iban?: string;
    bank2_bic?: string;
    payment_terms_default?: string;
    is_small_business?: boolean;
    invoice_template?: string;
    show_payment_qr?: boolean;
    /** Small "Erstellt mit Rechly · rechly.de" line on printed documents/PDFs; on unless false. */
    show_rechly_credit?: boolean;
    logo_base64?: string;
    logo_size?: "small" | "medium" | "large";
    invoice_number_pattern?: string;
    invoice_number_prefix?: string;
    invoiceNumberPrefix?: string;
    next_invoice_number?: number;
    /** Range for automatic customer numbers; off without a format. */
    customer_number_pattern?: string;
    next_customer_number?: number;
    nextInvoiceNumber?: number;
    intro_text_invoice?: string;
    intro_text_offer?: string;
    /** Closing texts printed after the totals ("Mit freundlichen Grüßen"); none on credit notes. */
    closing_text_invoice?: string;
    closing_text_offer?: string;
    /** Accent colour of printed documents (#rrggbb, readable on white); default blue when unset. */
    accent_color?: string;
    /** Payment term in days for new invoices (0–365); else read from payment_terms_default, else 14. */
    payment_days?: number;
    /** Text size of printed documents; absent means "normal". */
    pdf_font_size?: PdfFontSize;
    /** DIN 5008 return-address line above the recipient (window envelopes); shown unless false. */
    show_return_address_line?: boolean;
    seller_identifier?: PartyIdentifier;
}

export type PdfFontSize = "compact" | "normal" | "large";

export interface InvoiceItem {
    id?: string;
    /** Item name (BT-153), printed in bold. */
    description: string;
    /** Optional multi-line item description (BT-154), printed below the name. */
    long_description?: string;
    quantity: number;
    unit_of_measure?: string;
    price: number;
    tax_rate_percent?: number;
    discount_percent?: number;
    delivery_date?: string;
    delivery_date_until?: string;
    is_discount?: boolean;
    total?: number;
}

export type InvoiceDocumentType = "invoice" | "credit_note";

/** How prices were entered: "gross" = including VAT. Absent means net (the default). */
export type PriceMode = "net" | "gross";

export interface InvoicePrepayment {
    date: string;
    amount: number;
    reference?: string;
    invoice_number?: string;
}

/** A payment reminder letter for an overdue invoice (1 = Zahlungserinnerung, 2 = 1. Mahnung, 3 = 2. Mahnung). */
export interface DunningNotice {
    level: number;
    /** MA-YYYY-NNN, counted per company. */
    notice_number: string;
    issue_date: string;
    /** Mahngebühr in EUR, added to the open amount on the letter. */
    fee: number;
    days_overdue: number;
    notes?: string;
}

export interface Invoice {
    project_id?: string;
    id: string;
    document_type?: InvoiceDocumentType;
    preceding_invoice_number?: string;
    preceding_invoice_date?: string;
    prepayments?: InvoicePrepayment[];
    /** Payment reminders sent for this invoice, oldest first. Optional; absent on most invoices. */
    dunning_notices?: DunningNotice[];
    invoice_number?: string;
    client_id?: string | null;
    issue_date?: string;
    due_date?: string;
    delivery_date?: string;
    delivery_date_until?: string;
    status?: string;
    /** Date (YYYY-MM-DD) the invoice was marked paid; only kept while status is "paid". */
    paid_at?: string;
    /** Skonto: percentage and days from the invoice date. Both or none; never on credit notes. */
    skonto_percent?: number;
    skonto_days?: number;
    /** Amount the customer deducted as Skonto; only kept while status is "paid". */
    skonto_taken?: number;
    notes?: string;
    payment_terms?: string;
    intro_text?: string;
    purchase_order_ref?: string;
    project_ref?: string;
    contract_ref?: string;
    buyer_reference?: string;
    /** Delivery note number (Lieferschein-Nr., EN 16931 BT-16 despatch advice reference). */
    delivery_note_ref?: string;
    /** § 13b UStG: the recipient owes the VAT (reverse charge, category AE). Only stored as true; never with § 19. */
    reverse_charge?: boolean;
    e_invoice?: EInvoiceData;
    /** Only stored as "gross"; item prices stay net in both modes. */
    price_mode?: PriceMode;
    items?: InvoiceItem[];
    subtotal?: number;
    total_vat?: number;
    total_gross?: number;
    created_at?: number;
    updated_at?: number;
}

export interface InvoiceTemplate {
    id: string;
    name: string;
    client_id?: string | null;
    items: InvoiceItem[];
    notes?: string;
    payment_terms?: string;
    skonto_percent?: number;
    skonto_days?: number;
    intro_text?: string;
    purchase_order_ref?: string;
    project_ref?: string;
    contract_ref?: string;
    buyer_reference?: string;
    created_at?: number;
}

export interface Client {
    id: string;
    name?: string;
    /** Kundennummer: free text, unique among the clients (BT-46 without an own buyer identifier). */
    customer_number?: string;
    contact_person?: string;
    address_line1?: string;
    postal_code?: string;
    city?: string;
    country?: string;
    email?: string;
    phone?: string;
    vat_id?: string;
    tax_number?: string;
    leitweg_id?: string;
    buyer_identifier?: PartyIdentifier;
    delivery_locations?: DeliveryLocation[];
    created_at?: number;
}

export interface Product {
    id: string;
    name?: string;
    description?: string;
    price?: number;
    tax_rate_percent?: number;
    unit_of_measure?: string;
}

export interface Offer {
    id: string;
    offer_number?: string;
    issue_date?: string;
    valid_until?: string;
    client_id?: string | null;
    status?: string;
    /** Only stored as "gross"; item prices stay net in both modes. */
    price_mode?: PriceMode;
    items?: InvoiceItem[];
    subtotal?: number;
    total_vat?: number;
    total_gross?: number;
    notes?: string;
    payment_terms?: string;
    intro_text?: string;
    purchase_order_ref?: string;
    project_ref?: string;
    contract_ref?: string;
    buyer_reference?: string;
    created_at?: number;
}

export interface Expense {
    project_id?: string;
    id: string;
    vendor_name?: string;
    category?: string;
    amount_gross?: number;
    vat_rate?: number;
    date?: string;
    description?: string;
}

export type AiProvider = "ollama" | "openai" | "anthropic";

export type ModelTierId = "2b" | "3b" | "1.5b" | "0.5b";

/** Lookup order: the current model first, then the older ones. */
export const MODEL_TIER_IDS: readonly ModelTierId[] = ["2b", "1.5b", "3b", "0.5b"];

export interface ModelTier {
    id: ModelTierId;
    name: string;
    tag: string;
    modelIdentifier: string; // Ollama pull identifier
    paramSize: string;
    downloadSize: string;
    ramRequired: string;
    badge: string;
    description: string;
    recommendedFor: string;
    hfUrl: string;
    minRamGb: number;
    /** Older model: keeps working where it is installed, but is no longer offered for download. */
    legacy?: boolean;
}

export const RECHLY_MODEL_FAMILY: Record<ModelTierId, ModelTier> = {
    "2b": {
        id: "2b",
        name: "Rechly V6 (2B)",
        tag: "Aktuell",
        modelIdentifier: "jonprompter/rechly-v6-2b",
        paramSize: "2B Parameter",
        downloadSize: "2.0 GB",
        ramRequired: "~1.7 GB RAM",
        badge: "Für Rechly trainiert",
        description: "Erstellt Rechnungsentwürfe aus einem Satz. Kann Fehler machen: Bitte jeden Entwurf prüfen. Keine Steuerberatung.",
        recommendedFor: "Macs mit Apple Silicon und PCs ab 8 GB RAM",
        hfUrl: "https://huggingface.co/jonprompter/rechly-v6-2b",
        minRamGb: 4,
    },
    "3b": {
        id: "3b",
        name: "Rechly-DE-3B",
        tag: "Älter",
        modelIdentifier: "jonprompter/rechly-de-3b",
        paramSize: "3B Parameter",
        downloadSize: "1.93 GB",
        ramRequired: "~3.4 GB RAM",
        badge: "Älteres Modell",
        description: "Älteres Modell, nicht für Rechly trainiert. Lizenz nur für Forschung und Tests, keine gewerbliche Nutzung.",
        recommendedFor: "Apple Silicon (M1–M4), Workstations, PCs mit ≥ 8 GB RAM",
        hfUrl: "https://huggingface.co/jonprompter/rechly-de-3b",
        minRamGb: 8,
        legacy: true,
    },
    "1.5b": {
        id: "1.5b",
        name: "Rechly-DE-1.5B",
        tag: "Älter",
        modelIdentifier: "jonprompter/rechly-de-1.5b",
        paramSize: "1.5B Parameter",
        downloadSize: "986 MB",
        ramRequired: "~2.1 GB RAM",
        badge: "Älteres Modell",
        description: "Älteres Modell, nicht für Rechly trainiert. Deutlich ungenauer als Rechly V6.",
        recommendedFor: "Laptops, Intel MacBooks, PCs mit 4–8 GB RAM, 1 GB VPS",
        hfUrl: "https://huggingface.co/jonprompter/rechly-de-1.5b",
        minRamGb: 4,
        legacy: true,
    },
    "0.5b": {
        id: "0.5b",
        name: "Rechly-DE-0.5B",
        tag: "Älter",
        modelIdentifier: "jonprompter/rechly-de-0.5b",
        paramSize: "0.5B Parameter",
        downloadSize: "398 MB",
        ramRequired: "~0.9 GB RAM",
        badge: "Älteres Modell",
        description: "Älteres Modell, nicht für Rechly trainiert. Deutlich ungenauer als Rechly V6.",
        recommendedFor: "Ältere Geräte, Thin Clients, Micro-Instanzen, RAM < 4 GB",
        hfUrl: "https://huggingface.co/jonprompter/rechly-de-0.5b",
        minRamGb: 2,
        legacy: true,
    },
};

export interface SystemProfile {
    totalRamGb: number;
    arch: string;
    platform: string;
    cpuModel: string;
    isAppleSilicon: boolean;
    recommendedTier: ModelTierId;
    recommendationReason: string;
}

export interface AiSettings {
    active_provider: AiProvider;
    ollama_host: string;
    ollama_model: string;
    selected_tier?: ModelTierId;
    openai_key: string;
    openai_model: string;
    anthropic_key: string;
    anthropic_model: string;
    featured_model: string;
    ollama_url: string;
    hf_url: string;
}

export interface OllamaStatus {
    connected: boolean;
    models?: string[];
    installedTiers: Record<ModelTierId, boolean>;
    activeTier?: ModelTierId;
    hasFeaturedModel?: boolean;
    featuredModelName?: string;
    ollamaUrl?: string;
    hfUrl?: string;
    error?: string;
}

export interface OnboardingState {
    completed_at: string;
    /** When the user acknowledged local storage and their backup duty. */
    storage_consent_at: string;
    /** Whether the user opted in to cloud AI providers during setup. */
    cloud_ai_opt_in: boolean;
}

export interface StoreData {
    timeEntries?: import("./worklog").TimeEntry[];
    runningTimer?: import("./worklog").RunningTimer | null;
    calendar?: import("./calendar").CalendarEvent[];
    calendarReminders?: string[];
    business?: import("./business").BusinessData;
    version: number;
    initialized_at: string;
    company: Company;
    invoices: Invoice[];
    clients: Client[];
    products: Product[];
    offers: Offer[];
    expenses: Expense[];
    invoiceTemplates?: InvoiceTemplate[];
    aiSettings: AiSettings;
    /** Missing until the first-run setup assistant has been completed. */
    onboarding?: OnboardingState;
}

export interface CompleteOnboardingRequest {
    cloud_ai_opt_in: boolean;
    remove_sample_data: boolean;
}

/** One company ("Firma") in the multi-company registry. */
export interface CompanyProfile {
    id: string;
    name: string;
    relativeDir: string;
    createdAt: string;
    lastOpenedAt: string;
    color?: string;
}

export interface CompaniesState {
    profiles: CompanyProfile[];
    activeProfileId: string;
    active: CompanyProfile;
    /** True when started with --user-data-dir: switching is disabled. */
    disabled: boolean;
}

export interface CompanySwitchResult {
    success: boolean;
    active?: CompanyProfile;
    /** Soft blocker (running timer): ask the user, then retry with force. */
    needsConfirm?: boolean;
    reason?: string;
}

/** What a company holds, shown before it is deleted. */
export interface CompanyDeleteInfo {
    profile: CompanyProfile;
    isActive: boolean;
    deletable: boolean;
    /** Why it cannot be deleted (German/English via T), empty when deletable. */
    reason: string;
    /** null when the company's database could not be read. */
    counts: { invoices: number; offers: number; clients: number; expenses: number } | null;
    runningTimer: boolean;
    /** Company that becomes active when the active one is deleted. */
    fallback: CompanyProfile | null;
    backupDirectory: string;
}

export interface CompanyDeleteResult {
    success: boolean;
    deleted: CompanyProfile;
    active: CompanyProfile;
    /** True when the deleted company was active and the app moved to another one. */
    switched: boolean;
    /** Safety copy written before deleting (file or folder). */
    backupPath: string;
    /** Set when the folder could not be removed completely after unregistering. */
    warning?: string;
}

export interface AppInfo {
    version: string;
    platform: NodeJS.Platform;
    vaultPath: string;
}

export interface OllamaInstallInfo {
    installed: boolean;
    /** App bundle / executable that can be launched to start the server. */
    launchPath: string | null;
}

export interface OllamaPullProgress {
    status: string;
    completed?: number;
    total?: number;
    percent?: number;
}

/** Fields the renderer may send when creating or updating a record. */
export type Draft<T extends { id: string }> = Omit<Partial<T>, "id">;

export interface ExportResult {
    success: boolean;
    filePath?: string;
    error?: string;
}

export interface AppUpdateInfo {
    available: boolean;
    currentVersion: string;
    latestVersion?: string;
    releaseName?: string;
    releaseNotes?: string;
    releaseDate?: string;
    releaseUrl?: string;
    downloadUrl?: string;
    error?: string;
}

export interface AppUpdateProgress {
    percent: number;
    bytesPerSecond: number;
    transferred: number;
    total: number;
}
