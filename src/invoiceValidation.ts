import type { Invoice, InvoiceItem, InvoicePrepayment, Offer } from './types';
import { normalizeIntroText } from './introText';
import { parseEInvoiceData } from './identifiers';
import { T } from "./i18n";
import { documentTotals, lineAmounts, normalizePriceMode } from "./priceMode";
import { checkSkonto, invoiceSkonto, SKONTO_PROBLEM_MESSAGES } from "./skonto";

const cents = (n: number): number => {
    const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
    return rounded === 0 ? 0 : rounded;
};

const validDate = (value: unknown): value is string =>
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;

export const MAX_REFERENCE_LENGTH = 200;

export function normalizeReferenceField(value: unknown, label: string): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'string') throw new Error(T('{0} muss Text sein.', [label]));
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (/[\x00-\x1F\x7F]/.test(trimmed)) {
        throw new Error(T('{0} darf keine Steuerzeichen enthalten.', [label]));
    }
    if (trimmed.length > MAX_REFERENCE_LENGTH) {
        throw new Error(T('{0} darf maximal {1} Zeichen lang sein.', [label, MAX_REFERENCE_LENGTH]));
    }
    return trimmed;
}

function applyNormalizedReferences<T extends {
    purchase_order_ref?: string;
    project_ref?: string;
    contract_ref?: string;
    buyer_reference?: string;
}>(target: T, source: T): void {
    const entries: Array<[keyof T, string]> = [
        ['purchase_order_ref', T('Die Bestellnummer')],
        ['project_ref', T('Die Projekt-/Bauvorhaben-Referenz')],
        ['contract_ref', T('Die Vertragsnummer')],
        ['buyer_reference', T('Das Aktenzeichen / die Käuferreferenz')],
    ];
    for (const [key, label] of entries) {
        const val = normalizeReferenceField(source[key], label);
        if (val !== undefined) target[key] = val as T[keyof T];
        else delete target[key];
    }
}

export const MAX_ITEM_LONG_DESCRIPTION_LENGTH = 2000;

/** Optional multi-line item description (BT-154): keeps line breaks, rejects other control characters. */
export function normalizeItemLongDescription(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'string') throw new Error(T('Die Positionsbeschreibung muss Text sein.'));
    const text = value.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
    if (!text) return undefined;
    if (/[\x00-\x08\x0B-\x1F\x7F]/.test(text)) {
        throw new Error(T('Die Positionsbeschreibung darf keine Steuerzeichen enthalten.'));
    }
    if (text.length > MAX_ITEM_LONG_DESCRIPTION_LENGTH) {
        throw new Error(T('Die Positionsbeschreibung darf maximal {0} Zeichen lang sein.', [MAX_ITEM_LONG_DESCRIPTION_LENGTH]));
    }
    return text;
}

export interface ValidatedItemsSummary {
    items: InvoiceItem[];
    subtotal: number;
    total_vat: number;
    total_gross: number;
}

/**
 * Shared item validation and per-rate VAT calculation for invoices and offers.
 * Allows discount positions (negative price with positive quantity, or negative
 * quantity with positive price normalized to positive quantity + negative price).
 */
export function validateDocumentItems(
    rawItems: InvoiceItem[] | undefined,
    options: { allowNegativeTotal?: boolean; documentLabel?: string; priceMode?: unknown } = {},
): ValidatedItemsSummary {
    const priceMode = normalizePriceMode(options.priceMode);
    if (!Array.isArray(rawItems) || !rawItems.length) {
        throw new Error(T('Mindestens eine Position ist erforderlich.'));
    }

    const items = rawItems.map((item: InvoiceItem) => {
        const tax = item.tax_rate_percent ?? 0;
        const discount = item.discount_percent ?? 0;
        const itemDeliveryDate = item.delivery_date?.trim() || undefined;
        const itemDeliveryDateUntil = item.delivery_date_until?.trim() || undefined;

        if (itemDeliveryDate && !validDate(itemDeliveryDate)) {
            throw new Error(T('Das Leistungsdatum der Position ist ungültig.'));
        }
        if (itemDeliveryDateUntil && !validDate(itemDeliveryDateUntil)) {
            throw new Error(T('Das Enddatum des Leistungszeitraums der Position ist ungültig.'));
        }
        if (itemDeliveryDate && itemDeliveryDateUntil && itemDeliveryDateUntil < itemDeliveryDate) {
            throw new Error(T('Das Enddatum des Leistungszeitraums der Position darf nicht vor dem Beginn liegen.'));
        }

        if (
            !item.description?.trim() ||
            !Number.isFinite(item.quantity) ||
            item.quantity === 0 ||
            !Number.isFinite(item.price) ||
            !Number.isFinite(tax) ||
            tax < 0 ||
            tax > 100 ||
            !Number.isFinite(discount) ||
            discount < 0 ||
            discount > 100
        ) {
            throw new Error(T('Bitte prüfen Sie Beschreibung, Menge, Preis und Steuersatz jeder Position.'));
        }

        if (item.quantity < 0 && item.price < 0) {
            throw new Error(T('Menge und Preis dürfen nicht beide negativ sein.'));
        }

        let quantity = item.quantity;
        let price = item.price;
        // Normalize negative quantity + positive price to positive quantity + negative price.
        if (quantity < 0) {
            quantity = Math.abs(quantity);
            price = price === 0 ? 0 : -price;
        }

        // Net mode: cents(quantity × price × (1 − discount)). Gross mode: the net part of the gross line total.
        const line = lineAmounts({ quantity, price, tax_rate_percent: tax, discount_percent: discount }, priceMode);
        const total = line.net;
        if (
            !Number.isSafeInteger(Math.round(Math.abs(total) * 100)) ||
            (line.gross !== null && !Number.isSafeInteger(Math.round(Math.abs(line.gross) * 100)))
        ) {
            throw new Error(T('Der Positionsbetrag ist zu groß.'));
        }

        const cleanedItem: InvoiceItem = {
            ...item,
            description: item.description.trim(),
            quantity,
            price: price === 0 ? 0 : price,
            total,
        };
        if (item.is_discount !== undefined) {
            cleanedItem.is_discount = Boolean(item.is_discount);
        }
        const longDescription = normalizeItemLongDescription(item.long_description);
        if (longDescription) cleanedItem.long_description = longDescription;
        else delete cleanedItem.long_description;
        if (itemDeliveryDate) cleanedItem.delivery_date = itemDeliveryDate;
        else delete cleanedItem.delivery_date;
        if (itemDeliveryDateUntil) cleanedItem.delivery_date_until = itemDeliveryDateUntil;
        else delete cleanedItem.delivery_date_until;
        return cleanedItem;
    });

    // Net mode: VAT = cents(Σ net × rate) per rate. Gross mode: VAT = Σ gross − Σ net per rate.
    const totals = documentTotals(items, priceMode);
    const subtotal = totals.subtotal;
    const vat = totals.total_vat;
    const gross = totals.total_gross;

    if (!Number.isSafeInteger(Math.round(Math.abs(gross) * 100))) {
        throw new Error(T('Der Rechnungsbetrag ist zu groß.'));
    }

    if (!options.allowNegativeTotal && gross < 0) {
        const label = options.documentLabel || T('einer Rechnung');
        throw new Error(T('Der Gesamtbetrag {0} darf nicht negativ sein.', [label]));
    }

    return {
        items,
        subtotal,
        total_vat: vat,
        total_gross: gross,
    };
}

export function computeTotalPrepaid(prepayments?: InvoicePrepayment[]): number {
    if (!Array.isArray(prepayments) || !prepayments.length) return 0;
    let sum = 0;
    for (const p of prepayments) {
        if (Number.isFinite(p?.amount) && p.amount > 0) {
            sum = cents(sum + cents(p.amount));
        }
    }
    return sum;
}

export function computeDuePayableAmount(invoice: Pick<Invoice, 'total_gross' | 'prepayments'>): number {
    const gross = Number.isFinite(invoice.total_gross) ? (invoice.total_gross as number) : 0;
    const prepaid = computeTotalPrepaid(invoice.prepayments);
    return cents(gross - prepaid);
}

export function signedInvoiceAmount(invoice: Pick<Invoice, 'document_type' | 'total_gross' | 'subtotal'>, field: 'total_gross' | 'subtotal' = 'total_gross'): number {
    const val = Number(invoice[field]) || 0;
    return invoice.document_type === 'credit_note' ? -Math.abs(val) : val;
}

function validatePrepayments(raw: InvoicePrepayment[] | undefined, totalGross: number): InvoicePrepayment[] | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (!Array.isArray(raw)) throw new Error(T('Anzahlungen müssen eine Liste sein.'));
    if (!raw.length) return undefined;
    const cleaned = raw.map((entry) => {
        if (!entry || typeof entry !== 'object') throw new Error(T('Ungültige Anzahlung.'));
        if (!validDate(entry.date)) throw new Error(T('Das Datum der Anzahlung ist ungültig.'));
        if (typeof entry.amount !== 'number' || !Number.isFinite(entry.amount) || entry.amount <= 0) {
            throw new Error(T('Der Betrag einer Anzahlung muss größer als null sein.'));
        }
        const amount = cents(entry.amount);
        const reference = normalizeReferenceField(entry.reference, T('Die Referenz der Anzahlung'));
        const invoiceNumber = normalizeReferenceField(entry.invoice_number, T('Die Rechnungsnummer der Anzahlung'));
        return {
            date: entry.date,
            amount,
            ...(reference ? { reference } : {}),
            ...(invoiceNumber ? { invoice_number: invoiceNumber } : {}),
        };
    });
    const totalPrepaid = computeTotalPrepaid(cleaned);
    if (totalPrepaid > totalGross) {
        throw new Error(T('Die Summe der Anzahlungen darf den Bruttobetrag nicht übersteigen.'));
    }
    return cleaned;
}

/**
 * § 13b UStG (reverse charge): the recipient owes the VAT, so every line is
 * billed at 0 % and prices are net. A Kleinunternehmer (§ 19 UStG) never
 * issues reverse-charge invoices (§ 13b Abs. 5 Satz 8 UStG), so the two
 * cannot be combined.
 */
export function applyReverseCharge(invoice: Invoice, options: { isSmallBusiness?: boolean } = {}): Invoice {
    if (invoice.reverse_charge !== undefined && invoice.reverse_charge !== null && typeof invoice.reverse_charge !== 'boolean') {
        throw new Error(T('Ungültige Angabe zu § 13b UStG.'));
    }
    const next: Invoice = { ...invoice };
    if (next.reverse_charge !== true) {
        delete next.reverse_charge;
        return next;
    }
    if (options.isSmallBusiness) {
        throw new Error(T('§ 13b UStG (Steuerschuldnerschaft des Leistungsempfängers) ist mit der Kleinunternehmerregelung (§ 19 UStG) nicht möglich.'));
    }
    next.reverse_charge = true;
    delete next.price_mode;
    if (Array.isArray(next.items)) next.items = next.items.map(item => ({ ...item, tax_rate_percent: 0 }));
    return next;
}

/** Validate persisted invoices and compute authoritative totals from their positions. */
export function validateInvoice(invoice: Invoice, existing: Invoice[], clientIds: string[], options: { isSmallBusiness?: boolean } = {}): Invoice {
    invoice = applyReverseCharge(invoice, options);
    const documentType = invoice.document_type ?? 'invoice';
    if (documentType !== 'invoice' && documentType !== 'credit_note') {
        throw new Error(T('Ungültiger Dokumenttyp.'));
    }
    const number = invoice.invoice_number?.trim();
    if (!number) throw new Error(documentType === 'credit_note' ? T('Eine Gutschriftsnummer ist erforderlich.') : T('Eine Rechnungsnummer ist erforderlich.'));
    if (existing.some(i => i.id !== invoice.id && i.invoice_number?.trim() === number)) throw new Error(T('Diese Rechnungsnummer ist bereits vergeben.'));
    if (!invoice.client_id || !clientIds.includes(invoice.client_id)) throw new Error(T('Bitte wählen Sie einen vorhandenen Kunden aus.'));
    if (!validDate(invoice.issue_date) || !validDate(invoice.due_date) || invoice.due_date < invoice.issue_date) throw new Error(T('Rechnungsdatum und Fälligkeit sind ungültig.'));
    const deliveryDate = invoice.delivery_date?.trim() || undefined;
    const deliveryDateUntil = invoice.delivery_date_until?.trim() || undefined;
    if (deliveryDate && !validDate(deliveryDate)) throw new Error(T('Das Leistungsdatum ist ungültig.'));
    if (deliveryDateUntil && !validDate(deliveryDateUntil)) throw new Error(T('Das Enddatum des Leistungszeitraums ist ungültig.'));
    if (deliveryDate && deliveryDateUntil && deliveryDateUntil < deliveryDate) throw new Error(T('Das Enddatum des Leistungszeitraums darf nicht vor dem Beginn liegen.'));
    if (!['draft', 'sent', 'paid'].includes(invoice.status || '')) throw new Error(T('Ungültiger Rechnungsstatus.'));
    const paidAt = typeof invoice.paid_at === 'string' ? invoice.paid_at.trim() || undefined : undefined;
    if (invoice.paid_at !== undefined && invoice.paid_at !== null && typeof invoice.paid_at !== 'string') throw new Error(T('Das Zahlungsdatum ist ungültig.'));
    if (paidAt && !validDate(paidAt)) throw new Error(T('Das Zahlungsdatum ist ungültig.'));

    const precedingNumber = normalizeReferenceField(invoice.preceding_invoice_number, T('Die Bezugsrechnungsnummer'));
    const precedingDate = invoice.preceding_invoice_date?.trim() || undefined;
    if (precedingDate && !validDate(precedingDate)) {
        throw new Error(T('Das Datum der Bezugsrechnung ist ungültig.'));
    }

    if (invoice.price_mode !== undefined && invoice.price_mode !== null && invoice.price_mode !== 'net' && invoice.price_mode !== 'gross') {
        throw new Error(T('Ungültige Preiseingabe (netto oder brutto).'));
    }
    const priceMode = normalizePriceMode(invoice.price_mode);
    const { items, subtotal, total_vat, total_gross } = validateDocumentItems(invoice.items, {
        allowNegativeTotal: false,
        documentLabel: documentType === 'credit_note' ? T('einer Gutschrift') : T('einer Rechnung'),
        priceMode,
    });

    const prepayments = validatePrepayments(invoice.prepayments, total_gross);

    const introText = normalizeIntroText(invoice.intro_text);
    const cleanedInvoice: Invoice = {
        ...invoice,
        invoice_number: number,
        items,
        subtotal,
        total_vat,
        total_gross,
    };
    if (priceMode === 'gross') cleanedInvoice.price_mode = 'gross';
    else delete cleanedInvoice.price_mode;
    if (documentType === 'credit_note') cleanedInvoice.document_type = 'credit_note';
    else if (invoice.document_type === 'invoice') cleanedInvoice.document_type = 'invoice';
    else delete cleanedInvoice.document_type;
    if (precedingNumber) cleanedInvoice.preceding_invoice_number = precedingNumber;
    else delete cleanedInvoice.preceding_invoice_number;
    if (precedingDate) cleanedInvoice.preceding_invoice_date = precedingDate;
    else delete cleanedInvoice.preceding_invoice_date;
    if (prepayments) cleanedInvoice.prepayments = prepayments;
    else delete cleanedInvoice.prepayments;
    if (introText !== undefined) cleanedInvoice.intro_text = introText;
    else delete cleanedInvoice.intro_text;
    applyNormalizedReferences(cleanedInvoice, invoice);
    const deliveryNoteRef = normalizeReferenceField(invoice.delivery_note_ref, T('Die Lieferscheinnummer'));
    if (deliveryNoteRef) cleanedInvoice.delivery_note_ref = deliveryNoteRef;
    else delete cleanedInvoice.delivery_note_ref;
    if (invoice.e_invoice !== undefined && invoice.e_invoice !== null) {
        const parsedEinvoice = parseEInvoiceData(invoice.e_invoice);
        // § 13b UStG already says why every line has 0 %.
        if (cleanedInvoice.reverse_charge === true) delete parsedEinvoice.zero_vat;
        if (Object.keys(parsedEinvoice).length) cleanedInvoice.e_invoice = parsedEinvoice;
        else delete cleanedInvoice.e_invoice;
    } else {
        delete cleanedInvoice.e_invoice;
    }
    if (deliveryDate) cleanedInvoice.delivery_date = deliveryDate;
    else delete cleanedInvoice.delivery_date;
    if (deliveryDateUntil) cleanedInvoice.delivery_date_until = deliveryDateUntil;
    else delete cleanedInvoice.delivery_date_until;
    if (invoice.status === 'paid' && paidAt) cleanedInvoice.paid_at = paidAt;
    else delete cleanedInvoice.paid_at;
    const skonto = documentType === 'credit_note'
        ? null
        : checkSkonto({ percent: invoice.skonto_percent, days: invoice.skonto_days, issueDate: invoice.issue_date, dueDate: invoice.due_date });
    if (skonto?.problem) throw new Error(T(SKONTO_PROBLEM_MESSAGES[skonto.problem]));
    if (skonto?.terms) {
        cleanedInvoice.skonto_percent = skonto.terms.percent;
        cleanedInvoice.skonto_days = skonto.terms.days;
    } else {
        delete cleanedInvoice.skonto_percent;
        delete cleanedInvoice.skonto_days;
    }
    // Only the amount this invoice grants can have been deducted, and only from a payment.
    if (cleanedInvoice.status !== 'paid' || invoiceSkonto(cleanedInvoice)?.amount !== invoice.skonto_taken) delete cleanedInvoice.skonto_taken;
    return cleanedInvoice;
}

/**
 * Record whether the customer deducted the Skonto when an invoice becomes
 * "paid". Takes the validated invoice, so the amount comes from its own totals.
 */
export function applySkontoPayment(previous: Pick<Invoice, 'status'> | undefined, invoice: Invoice, withSkonto: unknown): Invoice {
    if (invoice.status !== 'paid' || previous?.status === 'paid') return invoice;
    const next = { ...invoice };
    delete next.skonto_taken;
    if (withSkonto !== true) return next;
    const skonto = invoiceSkonto(invoice);
    if (!skonto) throw new Error(T('Diese Rechnung gewährt kein Skonto.'));
    next.skonto_taken = skonto.amount;
    return next;
}

/**
 * Record the payment date when an invoice becomes "paid" (unless one was given).
 * Invoices that were already paid keep their date; legacy paid invoices without
 * a date stay without one. Leaving "paid" drops the date in validateInvoice.
 */
export function stampPaymentDate(previous: Pick<Invoice, 'status'> | undefined, next: Invoice, today: string): Invoice {
    if (next.status === 'paid' && previous?.status !== 'paid' && !next.paid_at) {
        return { ...next, paid_at: today };
    }
    return next;
}

/** Validate persisted offers using the shared item validation and total calculation. */
export function validateOffer(offer: Offer, existing: Offer[], clientIds: string[]): Offer {
    const number = offer.offer_number?.trim();
    if (!number) throw new Error(T('Eine Angebotsnummer ist erforderlich.'));
    if (existing.some(o => o.id !== offer.id && o.offer_number?.trim() === number)) {
        throw new Error(T('Diese Angebotsnummer ist bereits vergeben.'));
    }
    if (!offer.client_id || !clientIds.includes(offer.client_id)) {
        throw new Error(T('Bitte wählen Sie einen vorhandenen Kunden aus.'));
    }
    if (offer.issue_date !== undefined && offer.issue_date !== '' && !validDate(offer.issue_date)) {
        throw new Error(T('Das Angebotsdatum ist ungültig.'));
    }
    if (offer.valid_until !== undefined && offer.valid_until !== '' && !validDate(offer.valid_until)) {
        throw new Error(T('Das Gültigkeitsdatum ist ungültig.'));
    }
    if (offer.issue_date && offer.valid_until && offer.valid_until < offer.issue_date) {
        throw new Error(T('Das Gültigkeitsdatum darf nicht vor dem Angebotsdatum liegen.'));
    }
    if (offer.status !== undefined && !['draft', 'sent', 'accepted', 'declined', 'converted'].includes(offer.status)) {
        throw new Error(T('Ungültiger Angebotsstatus.'));
    }

    if (offer.price_mode !== undefined && offer.price_mode !== null && offer.price_mode !== 'net' && offer.price_mode !== 'gross') {
        throw new Error(T('Ungültige Preiseingabe (netto oder brutto).'));
    }
    const priceMode = normalizePriceMode(offer.price_mode);
    const { items, subtotal, total_vat, total_gross } = validateDocumentItems(offer.items, {
        allowNegativeTotal: false,
        documentLabel: T('eines Angebots'),
        priceMode,
    });

    const introText = normalizeIntroText(offer.intro_text);
    const cleanedOffer: Offer = {
        ...offer,
        offer_number: number,
        items,
        subtotal,
        total_vat,
        total_gross,
    };
    if (priceMode === 'gross') cleanedOffer.price_mode = 'gross';
    else delete cleanedOffer.price_mode;
    if (introText !== undefined) cleanedOffer.intro_text = introText;
    else delete cleanedOffer.intro_text;
    applyNormalizedReferences(cleanedOffer, offer);
    return cleanedOffer;
}
