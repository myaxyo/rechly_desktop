import type { Client, Company } from "./types";
import { T } from "./i18n";
import { formatInvoiceNumber, parseInvoiceNumberCounter } from "./invoiceNumbering";

/**
 * Customer numbers (Kundennummern): optional free text, unique among the clients of a company.
 * The automatic range uses the same placeholders as invoice numbers. It is off until a format
 * is set, and it only ever fills in a number, it never replaces one.
 */
export const MAX_CUSTOMER_NUMBER_LENGTH = 64;

type NumberedClient = Pick<Client, "id" | "name" | "customer_number">;
type NumberRange = Pick<Company, "customer_number_pattern" | "next_customer_number">;

/** "K-7" and "k-7" are too easy to mix up, so they count as the same number. */
const comparable = (value: string): string => value.trim().toLowerCase();
const rangePattern = (company: NumberRange | undefined): string => (company?.customer_number_pattern || "").trim();
const configuredCounter = (company: NumberRange | undefined): number => Math.max(1, Math.floor(Number(company?.next_customer_number)) || 1);

/** Single-line text, or undefined when empty. */
export function normalizeCustomerNumber(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== "string") throw new Error(T("{0} muss Text sein.", [T("Kundennummer")]));
    const text = value.replace(/[\x00-\x1F\x7F]+/g, " ").replace(/\s+/g, " ").trim();
    if (text.length > MAX_CUSTOMER_NUMBER_LENGTH) throw new Error(T("{0}: maximal {1} Zeichen.", [T("Kundennummer"), MAX_CUSTOMER_NUMBER_LENGTH]));
    return text || undefined;
}

/** The checked number for one client; throws when another client already has it. */
export function customerNumberFor(value: unknown, clientId: string, clients: readonly NumberedClient[]): string | undefined {
    const number = normalizeCustomerNumber(value);
    if (!number) return undefined;
    const owner = clients.find((c) => c.id !== clientId && c.customer_number && comparable(c.customer_number) === comparable(number));
    if (owner) throw new Error(T("Die Kundennummer {0} gehört bereits zu {1}.", [number, owner.name || T("Unbekannter Kunde")]));
    return number;
}

/** Next free number of the range, or "" when no format is set. The count goes on across years. */
export function getNextCustomerNumber(
    data: { company?: NumberRange; clients?: readonly NumberedClient[] },
    date: Date = new Date(),
): string {
    const pattern = rangePattern(data.company);
    if (!pattern) return "";
    const used = new Set<string>();
    let counter = configuredCounter(data.company);
    for (const { customer_number: number } of data.clients || []) {
        if (!number) continue;
        used.add(comparable(number));
        counter = Math.max(counter, (parseInvoiceNumberCounter(pattern, number) ?? 0) + 1);
    }
    let next = formatInvoiceNumber(pattern, counter, date);
    while (used.has(comparable(next))) next = formatInvoiceNumber(pattern, ++counter, date);
    return next;
}

/** Moves the counter past a used number of the range, so the number of a deleted client is not given out again. */
export function advanceCustomerNumberCounter(company: NumberRange, usedNumber: string | undefined): boolean {
    const pattern = rangePattern(company);
    const count = pattern && usedNumber ? parseInvoiceNumberCounter(pattern, usedNumber) : null;
    if (count === null || count < configuredCounter(company)) return false;
    company.next_customer_number = count + 1;
    return true;
}

/** Numbers the clients that have none, oldest first. Returns the new list and advances the counter of `company`. */
export function assignMissingCustomerNumbers(data: { company: NumberRange; clients: readonly Client[] }, date: Date = new Date()): Client[] {
    if (!rangePattern(data.company)) throw new Error(T("Bitte legen Sie zuerst ein Format für Kundennummern fest."));
    const clients = data.clients.map((c) => ({ ...c }));
    const missing = clients.filter((c) => !c.customer_number).sort((a, b) => (a.created_at || 0) - (b.created_at || 0));
    for (const client of missing) {
        client.customer_number = normalizeCustomerNumber(getNextCustomerNumber({ company: data.company, clients }, date));
        advanceCustomerNumberCounter(data.company, client.customer_number);
    }
    return clients;
}
