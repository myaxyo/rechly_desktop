import type { DunningNotice, Invoice } from "./types";
import { T } from "./i18n";

/**
 * Mahnwesen, as in the web app: up to three notices per overdue invoice.
 * Level 1 = Zahlungserinnerung, 2 = 1. Mahnung, 3 = 2. Mahnung.
 * Notices are kept on the invoice (`dunning_notices`); they are letters about the
 * invoice, not changes to it, so issued invoices stay locked.
 */
export const MAX_DUNNING_LEVEL = 3;
export const DEFAULT_DUNNING_FEES: Record<number, number> = { 1: 0, 2: 5, 3: 10 };
export const MAX_DUNNING_FEE = 1000;
export const MAX_DUNNING_NOTES_LENGTH = 1000;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NOTICE_NUMBER = /^MA-(\d{4})-(\d{1,6})$/;

function daysBetween(fromIso: string, toIso: string): number {
    const from = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
    const to = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(from) || Number.isNaN(to)) return 0;
    return Math.max(0, Math.round((to - from) / 86_400_000));
}

export function dunningLevelOf(invoice: Pick<Invoice, "dunning_notices">): number {
    return (invoice.dunning_notices || []).reduce((max, n) => Math.max(max, Number(n.level) || 0), 0);
}

/** Sent, unpaid and past the due date (the due date itself still counts as on time). */
export function isDunnable(invoice: Invoice, today: string): boolean {
    return (
        invoice.status === "sent" &&
        invoice.document_type !== "credit_note" &&
        typeof invoice.due_date === "string" &&
        invoice.due_date.slice(0, 10) < today &&
        dunningLevelOf(invoice) < MAX_DUNNING_LEVEL
    );
}

/** Next number MA-YYYY-NNN, counted over all notices of all invoices in this company. */
export function nextDunningNumber(invoices: Invoice[], year: number): string {
    let max = 0;
    for (const inv of invoices)
        for (const notice of inv.dunning_notices || []) {
            const match = NOTICE_NUMBER.exec(String(notice.notice_number || ""));
            if (match && Number(match[1]) === year) max = Math.max(max, Number(match[2]));
        }
    return `MA-${year}-${String(max + 1).padStart(3, "0")}`;
}

function normalizeFee(value: unknown): number {
    if (value === undefined || value === null || value === "") return 0;
    const fee = Number(value);
    if (!Number.isFinite(fee) || fee < 0 || fee > MAX_DUNNING_FEE || Math.abs(Math.round(fee * 100) - fee * 100) > 1e-6) {
        throw new Error(T("Mahngebühr: Bitte einen Betrag von 0 bis {0} € eingeben.", [MAX_DUNNING_FEE]));
    }
    return Math.round(fee * 100) / 100;
}

function normalizeNotes(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== "string") throw new Error(T("Der Zusatztext muss Text sein."));
    const text = value.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").trim();
    if (text.length > MAX_DUNNING_NOTES_LENGTH) {
        throw new Error(T("Der Zusatztext darf maximal {0} Zeichen lang sein.", [MAX_DUNNING_NOTES_LENGTH]));
    }
    return text || undefined;
}

/** Creates the next notice for an overdue invoice. Throws a German message when not allowed. */
export function createDunningNotice(
    invoice: Invoice,
    invoices: Invoice[],
    input: { fee?: unknown; notes?: unknown },
    today: string,
): DunningNotice {
    if (invoice.document_type === "credit_note") throw new Error(T("Für Gutschriften gibt es keine Mahnungen."));
    if (invoice.status !== "sent") throw new Error(T("Mahnungen gibt es nur für offene Rechnungen."));
    if (!invoice.due_date || invoice.due_date.slice(0, 10) >= today) {
        throw new Error(T("Die Rechnung ist noch nicht überfällig."));
    }
    const level = dunningLevelOf(invoice) + 1;
    if (level > MAX_DUNNING_LEVEL) throw new Error(T("Für diese Rechnung wurden bereits alle Mahnstufen erstellt."));
    const notes = normalizeNotes(input?.notes);
    return {
        level,
        notice_number: nextDunningNumber(invoices, Number(today.slice(0, 4))),
        issue_date: today,
        fee: normalizeFee(input?.fee),
        days_overdue: daysBetween(invoice.due_date, today),
        ...(notes ? { notes } : {}),
    };
}

/** Shape check for stored notices (backups, imports). Returns the cleaned list or throws. */
export function validateDunningNotices(value: unknown): DunningNotice[] | undefined {
    if (value === undefined || value === null) return undefined;
    if (!Array.isArray(value)) throw new Error(T("Mahnungen sind keine Liste."));
    return value.map((raw) => {
        const n = raw as Record<string, unknown>;
        if (!n || typeof n !== "object" || Array.isArray(n)) throw new Error(T("Ungültige Mahnung."));
        const level = Number(n.level);
        if (!Number.isInteger(level) || level < 1 || level > MAX_DUNNING_LEVEL) throw new Error(T("Ungültige Mahnung."));
        if (typeof n.notice_number !== "string" || !n.notice_number.trim()) throw new Error(T("Ungültige Mahnung."));
        if (typeof n.issue_date !== "string" || !ISO_DATE.test(n.issue_date)) throw new Error(T("Ungültige Mahnung."));
        const days = Number(n.days_overdue ?? 0);
        if (!Number.isFinite(days) || days < 0) throw new Error(T("Ungültige Mahnung."));
        const notes = normalizeNotes(n.notes);
        return {
            level,
            notice_number: n.notice_number.trim().slice(0, 40),
            issue_date: n.issue_date,
            fee: normalizeFee(n.fee),
            days_overdue: Math.round(days),
            ...(notes ? { notes } : {}),
        };
    });
}
