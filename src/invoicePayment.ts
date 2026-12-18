import QRCode from "qrcode";
import { buildGirocodePayload } from "./girocode";
import { computeDuePayableAmount } from "./invoiceValidation";
import type { Company, DunningNotice, Invoice } from "./types";

/** No network calls: the code is generated locally and contains only transfer details. */
export async function invoicePaymentQr(invoice: Invoice, company: Company): Promise<string | null> {
    if (!company.show_payment_qr || invoice.status === "paid" || invoice.document_type === "credit_note") {
        return null;
    }
    const dueAmount = computeDuePayableAmount(invoice);
    if (dueAmount < 0.01) return null;
    const payload = buildGirocodePayload({
        name: company.name || "",
        iban: company.bank_iban || "",
        bic: company.bank_bic,
        amount: dueAmount,
        reference: `Rechnung ${invoice.invoice_number || invoice.id}`,
    });
    return payload ? QRCode.toDataURL(payload, { errorCorrectionLevel: "M", margin: 4, width: 220 }) : null;
}

const DUNNING_REFERENCE_TITLES: Record<number, string> = { 1: "Zahlungserinnerung", 2: "1. Mahnung", 3: "2. Mahnung" };

/** GiroCode for a payment reminder: open amount plus the reminder fee. */
export async function dunningPaymentQr(invoice: Invoice, company: Company, notice: DunningNotice): Promise<string | null> {
    if (!company.show_payment_qr || invoice.status === "paid" || invoice.document_type === "credit_note") {
        return null;
    }
    const amount = Math.round((computeDuePayableAmount(invoice) + (Number(notice.fee) || 0)) * 100) / 100;
    if (amount < 0.01) return null;
    const payload = buildGirocodePayload({
        name: company.name || "",
        iban: company.bank_iban || "",
        bic: company.bank_bic,
        amount,
        reference: `${DUNNING_REFERENCE_TITLES[notice.level] || DUNNING_REFERENCE_TITLES[1]} ${invoice.invoice_number || invoice.id}`,
    });
    return payload ? QRCode.toDataURL(payload, { errorCorrectionLevel: "M", margin: 4, width: 220 }) : null;
}

