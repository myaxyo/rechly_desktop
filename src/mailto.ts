/**
 * "Per E-Mail senden": builds the mailto: link that opens a new message in the
 * user's default mail program (Outlook, Apple Mail, Thunderbird …) with the
 * client's address, a subject and a short text. A mailto: link cannot carry an
 * attachment, so the main process saves the PDF first and shows it in the
 * folder for the user to attach.
 *
 * Built in the main process from stored data only; the renderer never passes
 * a URL. No Electron dependency, so unit tests can use it directly.
 */
import { DT } from "./i18n";
import type { Client, Company, Invoice } from "./types";

/** Longest subject and text we put into the link (some mail programs cut long links). */
const MAX_SUBJECT_LENGTH = 200;
const MAX_BODY_LENGTH = 1500;

/** A plain e-mail address (no display name, no list, no header injection). */
export function isPlainEmailAddress(value: unknown): value is string {
    if (typeof value !== "string") return false;
    const text = value.trim();
    return text.length <= 254 && /^[^\s@<>(),;:"\\[\]?&=%#]+@[^\s@<>(),;:"\\[\]?&=%#]+\.[^\s@<>(),;:"\\[\]?&=%#]+$/.test(text);
}

/** True only for a mailto: URL (the one scheme "Per E-Mail senden" may open). */
export function isMailtoUrl(value: unknown): value is string {
    if (typeof value !== "string" || !value.startsWith("mailto:")) return false;
    try {
        return new URL(value).protocol === "mailto:";
    } catch {
        return false;
    }
}

function cap(text: string, max: number): string {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * mailto:<to>?subject=…&body=… with every part percent-encoded (RFC 6068).
 * Line breaks become CRLF. An invalid or missing address leaves "to" empty,
 * so the mail program opens with an empty recipient.
 */
export function buildMailtoUrl(input: { to?: string | null; subject: string; body: string }): string {
    const to = isPlainEmailAddress(input.to) ? encodeURIComponent(input.to.trim()).replace(/%40/g, "@") : "";
    const subject = cap(String(input.subject).replace(/[\r\n]+/g, " ").trim(), MAX_SUBJECT_LENGTH);
    const body = cap(String(input.body).replace(/\r\n?/g, "\n"), MAX_BODY_LENGTH).replace(/\n/g, "\r\n");
    return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function money(amount: number): string {
    return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(Number.isFinite(amount) ? amount : 0);
}

function dateDe(iso: string | undefined): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    return match ? `${match[3]}.${match[2]}.${match[1]}` : "";
}

/** Subject and text of the e-mail for one invoice or credit note, in the document language. */
export function invoiceMailContent(
    invoice: Invoice,
    company: Pick<Company, "name">,
    client: Pick<Client, "contact_person"> | null | undefined,
    openAmount: number,
): { subject: string; body: string } {
    const number = String(invoice.invoice_number || "").trim();
    const companyName = String(company.name || "").trim();
    const isCredit = invoice.document_type === "credit_note";
    const subject = isCredit
        ? (companyName ? DT("Gutschrift {0} – {1}", [number, companyName]) : DT("Gutschrift {0}", [number]))
        : (companyName ? DT("Rechnung {0} – {1}", [number, companyName]) : DT("Rechnung {0}", [number]));
    const contact = String(client?.contact_person || "").replace(/[\r\n]+/g, " ").trim();
    const lines = [
        contact ? DT("Guten Tag {0},", [contact]) : DT("Sehr geehrte Damen und Herren,"),
        "",
        isCredit
            ? DT("anbei erhalten Sie unsere Gutschrift {0} über {1}.", [number, money(Number(invoice.total_gross) || 0)])
            : DT("anbei erhalten Sie unsere Rechnung {0} über {1}.", [number, money(Number(invoice.total_gross) || 0)]),
    ];
    if (!isCredit && invoice.status === "paid") {
        lines.push(DT("Der Betrag ist bereits bezahlt – vielen Dank."));
    } else if (!isCredit && openAmount >= 0.01 && dateDe(invoice.due_date)) {
        lines.push(DT("Bitte überweisen Sie {0} bis zum {1}.", [money(openAmount), dateDe(invoice.due_date)]));
    }
    lines.push("", DT("Mit freundlichen Grüßen"));
    if (companyName) lines.push(companyName);
    return { subject, body: lines.join("\n") };
}
