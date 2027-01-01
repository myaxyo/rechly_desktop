import type { Invoice } from "./types";
import { T } from "./i18n";
import { isCalendarDay } from "./localDate";

/**
 * Rules for issued invoices, the same as in the web app.
 *
 * New invoices start as drafts. Once an invoice is marked as sent (or paid) it is an
 * issued document: its content stays as it is, it is not turned back into a draft and
 * it is not deleted. Mistakes are corrected with a credit note (Gutschrift), which is
 * how issued invoices are corrected under § 14 UStG. "Paid" can be undone, for a
 * payment that was marked by mistake.
 */
export type InvoiceStatus = "draft" | "sent" | "paid";

export const INVOICE_STATUS_TRANSITIONS: Record<InvoiceStatus, readonly InvoiceStatus[]> = {
    draft: ["sent", "paid"],
    sent: ["paid"],
    paid: ["sent"],
};

export function normalizeInvoiceStatus(status: unknown): InvoiceStatus {
    return status === "sent" || status === "paid" ? status : "draft";
}

export function canChangeInvoiceStatus(from: unknown, to: unknown): boolean {
    const current = normalizeInvoiceStatus(from);
    if (to !== "draft" && to !== "sent" && to !== "paid") return false;
    return current === to || INVOICE_STATUS_TRANSITIONS[current].includes(to);
}

/** Sent and paid invoices (and credit notes) are issued documents. */
export function isInvoiceLocked(invoice: Pick<Invoice, "status"> | undefined): boolean {
    return normalizeInvoiceStatus(invoice?.status) !== "draft";
}

export const LOCKED_INVOICE_MESSAGE =
    "Versendete und bezahlte Rechnungen bleiben unverändert. Fehler korrigieren Sie über eine Gutschrift.";
export const LOCKED_DELETE_MESSAGE =
    "Versendete und bezahlte Rechnungen werden aufbewahrt und können nicht gelöscht werden. Fehler korrigieren Sie über eine Gutschrift.";
export const STATUS_LOCKED_MESSAGE =
    "Eine versendete Rechnung kann nicht zurück in den Entwurf. Fehler korrigieren Sie über eine Gutschrift.";

/** Fields that may change on an issued invoice. Everything else stays as issued. */
const ISSUED_EDITABLE_FIELDS = new Set(["status", "updated_at", "id"]);
/** Details of a payment, accepted together with the change to "paid". */
const PAYMENT_FIELDS = new Set(["paid_at", "with_skonto"]);
export const INVALID_PAYMENT_DATE_MESSAGE = "Das Zahlungsdatum ist ungültig.";

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Checks an update before it is applied. Drafts may change freely (apart from the status
 * rules); issued invoices only accept a status change, with the payment details when they
 * become paid. On a paid invoice the day of the payment can be corrected, because it is not
 * part of the issued document. Repeating an unchanged value is fine.
 */
export function assertInvoiceUpdateAllowed(existing: Invoice, patch: Partial<Invoice> & { with_skonto?: boolean }): void {
    if (patch.status !== undefined && !canChangeInvoiceStatus(existing.status, patch.status)) {
        throw new Error(T(STATUS_LOCKED_MESSAGE));
    }
    if (!isInvoiceLocked(existing)) return;
    const wasPaid = normalizeInvoiceStatus(existing.status) === "paid";
    const becomesPaid = patch.status === "paid" && !wasPaid;
    const staysPaid = wasPaid && (patch.status ?? "paid") === "paid";
    const record = existing as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(patch)) {
        if (ISSUED_EDITABLE_FIELDS.has(key) || (becomesPaid && PAYMENT_FIELDS.has(key))) continue;
        if (key === "paid_at" && staysPaid) {
            if (!same(value, record[key]) && !isCalendarDay(value)) throw new Error(T(INVALID_PAYMENT_DATE_MESSAGE));
            continue;
        }
        if (!same(value, record[key])) throw new Error(T(LOCKED_INVOICE_MESSAGE));
    }
}

export function assertInvoiceDeletable(invoice: Pick<Invoice, "status"> | undefined): void {
    if (invoice && isInvoiceLocked(invoice)) throw new Error(T(LOCKED_DELETE_MESSAGE));
}

/**
 * VAT rates for products, expenses and lines: 0 to 100 % with up to two decimals
 * (e.g. 19, 7, 7.8 for § 24 UStG, 20 for Austrian VAT).
 */
export function isValidVatRate(value: unknown): value is number {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) return false;
    return Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}

export const INVALID_VAT_RATE_MESSAGE =
    "Ungültiger Steuersatz: erlaubt sind 0 bis 100 % mit höchstens zwei Nachkommastellen.";

export function assertVatRate(value: unknown): void {
    if (value === undefined || value === null) return;
    if (!isValidVatRate(value)) throw new Error(T(INVALID_VAT_RATE_MESSAGE));
}
