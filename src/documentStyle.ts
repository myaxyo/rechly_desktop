/**
 * Main-process access to the shared document options in ui/documentStyle.js
 * (accent colour, closing texts, payment term in days), plus the checks that
 * run when the company settings are saved. No Electron dependency, so unit
 * tests can use it directly.
 */
import path from "node:path";
import { T } from "./i18n";
import type { Company } from "./types";

interface DocStyleRuntime {
    DEFAULT_ACCENT_COLOR: string;
    MAX_CLOSING_TEXT_LENGTH: number;
    PAYMENT_DAYS_MAX: number;
    DEFAULT_PAYMENT_DAYS: number;
    normalizeHexColor(value: unknown): string | null;
    isReadableAccent(value: unknown): boolean;
    normalizePaymentDays(value: unknown): number | null;
    paymentDaysFromTerms(terms: unknown): number | null;
    companyPaymentDays(company?: Partial<Company> | null): number;
    documentPaymentDays(terms: unknown, company?: Partial<Company> | null): number;
    localIsoDate(date?: Date): string;
    addIsoDays(isoDate: string, days: number): string;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const runtime: DocStyleRuntime = require(path.join(__dirname, "..", "ui", "documentStyle.js"));

export const {
    DEFAULT_ACCENT_COLOR,
    MAX_CLOSING_TEXT_LENGTH,
    PAYMENT_DAYS_MAX,
    normalizeHexColor,
    isReadableAccent,
    normalizePaymentDays,
    paymentDaysFromTerms,
    companyPaymentDays,
    documentPaymentDays,
    localIsoDate,
    addIsoDays,
} = runtime;

function normalizeClosingText(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== "string") throw new Error(T("Der Schlusstext muss Text sein."));
    const text = value.replace(/\r\n?/g, "\n").trim();
    if (text.length > MAX_CLOSING_TEXT_LENGTH) {
        throw new Error(T("Der Schlusstext darf maximal {0} Zeichen lang sein.", [MAX_CLOSING_TEXT_LENGTH]));
    }
    return text;
}

/**
 * Checks and cleans the document options of a company before it is stored.
 * Empty values are removed, so the defaults (blue, no closing text, days from
 * the payment terms text) apply. Throws a German message for invalid input.
 */
export function normalizeDocumentOptions(company: Company): Company {
    const cleaned: Company = { ...company };

    if (cleaned.accent_color === undefined || cleaned.accent_color === null || cleaned.accent_color === "") {
        delete cleaned.accent_color;
    } else {
        const hex = normalizeHexColor(cleaned.accent_color);
        if (!hex) throw new Error(T("Bitte eine Farbe im Format #RRGGBB wählen."));
        if (!isReadableAccent(hex)) {
            throw new Error(T("Diese Farbe ist auf weißem Papier zu hell. Bitte eine dunklere Farbe wählen."));
        }
        if (hex === DEFAULT_ACCENT_COLOR) delete cleaned.accent_color;
        else cleaned.accent_color = hex;
    }

    for (const key of ["closing_text_invoice", "closing_text_offer"] as const) {
        const text = normalizeClosingText(cleaned[key]);
        if (text) cleaned[key] = text;
        else delete cleaned[key];
    }

    if (cleaned.payment_days === undefined || cleaned.payment_days === null) {
        delete cleaned.payment_days;
    } else {
        const days = normalizePaymentDays(cleaned.payment_days);
        if (days === null) throw new Error(T("Zahlungsziel: Bitte eine ganze Zahl von 0 bis {0} Tagen eingeben.", [PAYMENT_DAYS_MAX]));
        cleaned.payment_days = days;
    }

    if (typeof cleaned.payment_terms_default === "string") {
        cleaned.payment_terms_default = cleaned.payment_terms_default.replace(/\r\n?/g, "\n").trim();
        if (cleaned.payment_terms_default.length > 500) {
            throw new Error(T("Die Zahlungsbedingungen dürfen maximal {0} Zeichen lang sein.", [500]));
        }
    }
    return cleaned;
}

/** Due date for a new invoice issued on `issueDate`, from its own terms text or the company setting. */
export function dueDateFor(issueDate: string, terms: unknown, company?: Partial<Company> | null): string {
    return addIsoDays(issueDate, documentPaymentDays(terms, company));
}
