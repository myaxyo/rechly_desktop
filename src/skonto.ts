/**
 * Main-process access to the shared Skonto rules in ui/skonto.js (percentage
 * and days of an early payment discount). No Electron dependency, so unit
 * tests can use it directly.
 */
import path from "node:path";
import type { Invoice } from "./types";

export type SkontoProblem = "incomplete" | "percent" | "days" | "afterDueDate";

export interface SkontoOffer {
    percent: number;
    /** Days from the invoice date. */
    days: number;
    /** Last day for the deduction (YYYY-MM-DD). */
    until: string;
    /** Amount due without the deduction. */
    due: number;
    /** Amount that may be deducted. */
    amount: number;
    /** What the customer pays with the deduction. */
    payable: number;
}

type SkontoFields = Pick<Invoice, "skonto_percent" | "skonto_days" | "skonto_taken">;
type SkontoInvoice = SkontoFields & Pick<Invoice, "document_type" | "issue_date" | "total_gross" | "prepayments" | "status">;

interface SkontoRuntime {
    SKONTO_PROBLEM_MESSAGES: Record<SkontoProblem, string>;
    checkSkonto(input: { percent: unknown; days: unknown; issueDate?: string; dueDate?: string }): {
        terms: { percent: number; days: number } | null;
        problem: SkontoProblem | null;
    };
    invoiceSkonto(invoice: SkontoInvoice): SkontoOffer | null;
    eInvoicePaymentTerms(invoice: SkontoInvoice, terms: string): string;
    skontoTaken(invoice: SkontoInvoice): number;
    cleanSkontoFields(record: object, paid: boolean): SkontoFields;
    parsePaymentAgreement(text: string): { dueDays: number | null; skonto: { percent: number; days: number | null } | null };
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const runtime: SkontoRuntime = require(path.join(__dirname, "..", "ui", "skonto.js"));

export const {
    SKONTO_PROBLEM_MESSAGES,
    checkSkonto,
    invoiceSkonto,
    eInvoicePaymentTerms,
    skontoTaken,
    cleanSkontoFields,
    parsePaymentAgreement,
} = runtime;
