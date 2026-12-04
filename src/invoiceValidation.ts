import type { Invoice, InvoiceItem, Offer } from './types';
import { normalizeIntroText } from './introText';
import { parseEInvoiceData } from './identifiers';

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
    if (typeof value !== 'string') throw new Error(`${label} muss Text sein.`);
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (/[\x00-\x1F\x7F]/.test(trimmed)) {
        throw new Error(`${label} darf keine Steuerzeichen enthalten.`);
    }
    if (trimmed.length > MAX_REFERENCE_LENGTH) {
        throw new Error(`${label} darf maximal ${MAX_REFERENCE_LENGTH} Zeichen lang sein.`);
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
        ['purchase_order_ref', 'Die Bestellnummer'],
        ['project_ref', 'Die Projekt-/Bauvorhaben-Referenz'],
        ['contract_ref', 'Die Vertragsnummer'],
        ['buyer_reference', 'Das Aktenzeichen / die Käuferreferenz'],
    ];
    for (const [key, label] of entries) {
        const val = normalizeReferenceField(source[key], label);
        if (val !== undefined) target[key] = val as T[keyof T];
        else delete target[key];
    }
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
    options: { allowNegativeTotal?: boolean; documentLabel?: string } = {},
): ValidatedItemsSummary {
    if (!Array.isArray(rawItems) || !rawItems.length) {
        throw new Error('Mindestens eine Position ist erforderlich.');
    }

    const groups = new Map<number, number>();
    const items = rawItems.map((item: InvoiceItem) => {
        const tax = item.tax_rate_percent ?? 0;
        const discount = item.discount_percent ?? 0;
        const itemDeliveryDate = item.delivery_date?.trim() || undefined;
        const itemDeliveryDateUntil = item.delivery_date_until?.trim() || undefined;

        if (itemDeliveryDate && !validDate(itemDeliveryDate)) {
            throw new Error('Das Leistungsdatum der Position ist ungültig.');
        }
        if (itemDeliveryDateUntil && !validDate(itemDeliveryDateUntil)) {
            throw new Error('Das Enddatum des Leistungszeitraums der Position ist ungültig.');
        }
        if (itemDeliveryDate && itemDeliveryDateUntil && itemDeliveryDateUntil < itemDeliveryDate) {
            throw new Error('Das Enddatum des Leistungszeitraums der Position darf nicht vor dem Beginn liegen.');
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
            throw new Error('Bitte prüfen Sie Beschreibung, Menge, Preis und Steuersatz jeder Position.');
        }

        if (item.quantity < 0 && item.price < 0) {
            throw new Error('Menge und Preis dürfen nicht beide negativ sein.');
        }

        let quantity = item.quantity;
        let price = item.price;
        // Normalize negative quantity + positive price to positive quantity + negative price.
        if (quantity < 0) {
            quantity = Math.abs(quantity);
            price = price === 0 ? 0 : -price;
        }

        const total = cents(quantity * price * (1 - discount / 100));
        if (!Number.isSafeInteger(Math.round(Math.abs(total) * 100))) {
            throw new Error('Der Positionsbetrag ist zu groß.');
        }

        groups.set(tax, cents((groups.get(tax) ?? 0) + total));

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
        if (itemDeliveryDate) cleanedItem.delivery_date = itemDeliveryDate;
        else delete cleanedItem.delivery_date;
        if (itemDeliveryDateUntil) cleanedItem.delivery_date_until = itemDeliveryDateUntil;
        else delete cleanedItem.delivery_date_until;
        return cleanedItem;
    });

    let subtotal = 0;
    let vat = 0;
    for (const [rate, net] of groups) {
        subtotal = cents(subtotal + net);
        vat = cents(vat + cents((net * rate) / 100));
    }
    const gross = cents(subtotal + vat);

    if (!Number.isSafeInteger(Math.round(Math.abs(gross) * 100))) {
        throw new Error('Der Rechnungsbetrag ist zu groß.');
    }

    if (!options.allowNegativeTotal && gross < 0) {
        const label = options.documentLabel || 'einer Rechnung';
        throw new Error(`Der Gesamtbetrag ${label} darf nicht negativ sein.`);
    }

    return {
        items,
        subtotal,
        total_vat: vat,
        total_gross: gross,
    };
}

/** Validate persisted invoices and compute authoritative totals from their positions. */
export function validateInvoice(invoice: Invoice, existing: Invoice[], clientIds: string[]): Invoice {
    const number = invoice.invoice_number?.trim();
    if (!number) throw new Error('Eine Rechnungsnummer ist erforderlich.');
    if (existing.some(i => i.id !== invoice.id && i.invoice_number?.trim() === number)) throw new Error('Diese Rechnungsnummer ist bereits vergeben.');
    if (!invoice.client_id || !clientIds.includes(invoice.client_id)) throw new Error('Bitte wählen Sie einen vorhandenen Kunden aus.');
    if (!validDate(invoice.issue_date) || !validDate(invoice.due_date) || invoice.due_date < invoice.issue_date) throw new Error('Rechnungsdatum und Fälligkeit sind ungültig.');
    const deliveryDate = invoice.delivery_date?.trim() || undefined;
    const deliveryDateUntil = invoice.delivery_date_until?.trim() || undefined;
    if (deliveryDate && !validDate(deliveryDate)) throw new Error('Das Leistungsdatum ist ungültig.');
    if (deliveryDateUntil && !validDate(deliveryDateUntil)) throw new Error('Das Enddatum des Leistungszeitraums ist ungültig.');
    if (deliveryDate && deliveryDateUntil && deliveryDateUntil < deliveryDate) throw new Error('Das Enddatum des Leistungszeitraums darf nicht vor dem Beginn liegen.');
    if (!['draft', 'sent', 'paid'].includes(invoice.status || '')) throw new Error('Ungültiger Rechnungsstatus.');

    const { items, subtotal, total_vat, total_gross } = validateDocumentItems(invoice.items, {
        allowNegativeTotal: false,
        documentLabel: 'einer Rechnung',
    });

    const introText = normalizeIntroText(invoice.intro_text);
    const cleanedInvoice: Invoice = {
        ...invoice,
        invoice_number: number,
        items,
        subtotal,
        total_vat,
        total_gross,
    };
    if (introText !== undefined) cleanedInvoice.intro_text = introText;
    else delete cleanedInvoice.intro_text;
    applyNormalizedReferences(cleanedInvoice, invoice);
    if (invoice.e_invoice !== undefined && invoice.e_invoice !== null) {
        const parsedEinvoice = parseEInvoiceData(invoice.e_invoice);
        if (Object.keys(parsedEinvoice).length) cleanedInvoice.e_invoice = parsedEinvoice;
        else delete cleanedInvoice.e_invoice;
    } else {
        delete cleanedInvoice.e_invoice;
    }
    if (deliveryDate) cleanedInvoice.delivery_date = deliveryDate;
    else delete cleanedInvoice.delivery_date;
    if (deliveryDateUntil) cleanedInvoice.delivery_date_until = deliveryDateUntil;
    else delete cleanedInvoice.delivery_date_until;
    return cleanedInvoice;
}

/** Validate persisted offers using the shared item validation and total calculation. */
export function validateOffer(offer: Offer, existing: Offer[], clientIds: string[]): Offer {
    const number = offer.offer_number?.trim();
    if (!number) throw new Error('Eine Angebotsnummer ist erforderlich.');
    if (existing.some(o => o.id !== offer.id && o.offer_number?.trim() === number)) {
        throw new Error('Diese Angebotsnummer ist bereits vergeben.');
    }
    if (!offer.client_id || !clientIds.includes(offer.client_id)) {
        throw new Error('Bitte wählen Sie einen vorhandenen Kunden aus.');
    }
    if (offer.issue_date !== undefined && offer.issue_date !== '' && !validDate(offer.issue_date)) {
        throw new Error('Das Angebotsdatum ist ungültig.');
    }
    if (offer.valid_until !== undefined && offer.valid_until !== '' && !validDate(offer.valid_until)) {
        throw new Error('Das Gültigkeitsdatum ist ungültig.');
    }
    if (offer.issue_date && offer.valid_until && offer.valid_until < offer.issue_date) {
        throw new Error('Das Gültigkeitsdatum darf nicht vor dem Angebotsdatum liegen.');
    }
    if (offer.status !== undefined && !['draft', 'sent', 'accepted', 'declined', 'converted'].includes(offer.status)) {
        throw new Error('Ungültiger Angebotsstatus.');
    }

    const { items, subtotal, total_vat, total_gross } = validateDocumentItems(offer.items, {
        allowNegativeTotal: false,
        documentLabel: 'eines Angebots',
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
    if (introText !== undefined) cleanedOffer.intro_text = introText;
    else delete cleanedOffer.intro_text;
    applyNormalizedReferences(cleanedOffer, offer);
    return cleanedOffer;
}
