/**
 * Rechly Desktop Offline E-Rechnung & DATEV Engine
 * On-device XML and CSV generation without external services.
 */

import type { Client, Company, DeliveryLocation, Invoice, PartyIdentifier } from "./types";
import { parseEInvoiceData, parseIdentifier } from "./identifiers";
import { localIsoDate } from "./localDate";
import { lineAmounts, normalizePriceMode } from "./priceMode";
import { isInvoiceLocked } from "./invoiceRules";
import { eInvoicePaymentTerms } from "./skonto";
import { effectiveZeroVat, zeroVatCategory, type ZeroVatCategory } from "./zeroVat";

function escapeXml(unsafe: string | number | null | undefined): string {
    if (!unsafe) return "";
    return String(unsafe)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

const UNIT_CODES: Record<string, string> = {
    stück: "H87", stueck: "H87", stk: "H87", piece: "H87", pieces: "H87", pc: "H87", pcs: "H87", h87: "H87",
    stunde: "HUR", stunden: "HUR", std: "HUR", h: "HUR", hur: "HUR", hour: "HUR", hours: "HUR", hr: "HUR", hrs: "HUR",
    tag: "DAY", tage: "DAY", day: "DAY", days: "DAY",
    monat: "MON", monate: "MON", month: "MON", months: "MON",
    pauschal: "LS", pauschale: "LS", flat: "LS", ls: "LS", "flat rate": "LS", "lump sum": "LS",
    kg: "KGM", liter: "LTR", l: "LTR", "m²": "MTK", m2: "MTK", m: "MTR",
};

function unitCode(unit: string | undefined): string {
    const key = (unit || "").trim().replace(/\.$/, "").toLowerCase();
    return UNIT_CODES[key] || "C62";
}

function countryCode(country: string | undefined): string {
    const c = (country || "DE").trim();
    if (/^[A-Za-z]{2}$/.test(c)) return c.toUpperCase();
    if (c.toLowerCase() === "deutschland") return "DE";
    if (c.toLowerCase() === "österreich" || c.toLowerCase() === "austria") return "AT";
    if (c.toLowerCase() === "schweiz" || c.toLowerCase() === "switzerland") return "CH";
    return "DE";
}

function trimmed(value: string | null | undefined): string {
    return typeof value === "string" ? value.trim() : "";
}

/**
 * EN 16931 BR-CO-26 requires a seller identifier (BT-29), a seller legal
 * registration identifier (BT-30), or a seller VAT identifier (BT-31).
 * A Steuernummer written only with schemeID FC is BT-32 and does not count.
 * Callers that export XML or PDF must surface this warning instead of writing
 * a file validators will reject.
 */
export function eInvoiceSellerIdentifierWarning(
    company: Pick<Company, "vat_id" | "tax_number" | "seller_identifier"> | null | undefined
): string | null {
    if (trimmed(company?.vat_id) || trimmed(company?.tax_number) || trimmed(company?.seller_identifier?.value)) return null;
    return "E-Rechnung unvollständig (EN 16931, BR-CO-26): Es fehlt eine Verkäuferkennung. Hinterlegen Sie in den Einstellungen eine USt-IdNr. (BT-31), eine Steuernummer oder eine Verkäufer-GLN (BT-29). Die USt-IdNr. wird als BT-31 geschrieben; eine Steuernummer ohne USt-IdNr. wird als Seller identifier (BT-29) und zusätzlich als Steuernummer (BT-32) geschrieben. Ohne eine dieser Angaben fehlen BT-29, BT-30 und BT-31, und der Export wird nicht gespeichert.";
}

/** True when the invoice is billed under § 13b UStG (reverse charge). Never together with § 19 UStG. */
export function isReverseChargeInvoice(invoice: Pick<Invoice, "reverse_charge">, company: Pick<Company, "is_small_business">): boolean {
    return invoice.reverse_charge === true && !company.is_small_business;
}

/** Exemption reason text (BT-120) for § 13b UStG. */
export const REVERSE_CHARGE_EXEMPTION_REASON = "Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG)";

/**
 * EN 16931 BR-AE-2: a reverse-charge (AE) invoice needs the buyer's VAT
 * identifier (BT-48) or legal registration identifier (BT-47). Rechly writes
 * the client's USt-IdNr. as BT-48, so without it validators reject the file.
 * The seller side (BT-31 or BT-32) is already covered by the BR-CO-26 check.
 */
export function eInvoiceReverseChargeWarning(
    invoice: Pick<Invoice, "reverse_charge">,
    company: Pick<Company, "is_small_business">,
    client: Pick<Client, "vat_id"> | null | undefined
): string | null {
    if (!isReverseChargeInvoice(invoice, company)) return null;
    if (trimmed(client?.vat_id)) return null;
    return "E-Rechnung unvollständig (EN 16931, BR-AE-2): Für eine Rechnung nach § 13b UStG braucht die E-Rechnung die USt-IdNr. des Kunden. Tragen Sie sie beim Kunden ein. Die Rechnung als normales PDF können Sie trotzdem speichern.";
}

/**
 * What the chosen reason for 0 % VAT requires in the e-invoice. Returned as a
 * readable message, so the user learns which field is missing instead of
 * getting a file that validators reject.
 */
export function eInvoiceZeroVatWarning(
    invoice: Pick<Invoice, "items" | "e_invoice" | "reverse_charge">,
    company: Pick<Company, "is_small_business" | "vat_id" | "tax_number" | "seller_identifier">,
    client: Pick<Client, "vat_id" | "country"> | null | undefined
): string | null {
    const zeroVat = effectiveZeroVat(invoice, company);
    if (!zeroVat) return null;
    const buyerVatId = trimmed(client?.vat_id).replace(/\s+/g, "").toUpperCase();
    const sellerVatId = trimmed(company.vat_id);
    if (zeroVat.reason === "reverse_charge" && !buyerVatId) {
        return eInvoiceReverseChargeWarning({ reverse_charge: true }, company, client);
    }
    if (zeroVat.reason === "intra_eu_supply") {
        // BR-IC-02 and BR-IC-12
        if (!sellerVatId) return "E-Rechnung unvollständig (EN 16931, BR-IC-2): Für eine innergemeinschaftliche Lieferung braucht die E-Rechnung Ihre USt-IdNr. Tragen Sie sie in den Einstellungen ein.";
        if (!buyerVatId) return "E-Rechnung unvollständig (EN 16931, BR-IC-2): Für eine innergemeinschaftliche Lieferung braucht die E-Rechnung die USt-IdNr. des Kunden. Tragen Sie sie beim Kunden ein.";
        if (buyerVatId.startsWith("DE")) return "E-Rechnung unvollständig: Eine innergemeinschaftliche Lieferung braucht eine USt-IdNr. des Kunden aus einem anderen EU-Land.";
        const destination = trimmed(invoice.e_invoice?.delivery?.country) || countryCode(client?.country);
        if (destination.toUpperCase() === "DE") return "E-Rechnung unvollständig: Eine innergemeinschaftliche Lieferung geht in ein anderes EU-Land. Bitte prüfen Sie das Land des Kunden oder den Lieferort.";
    }
    // BR-G-02
    if (zeroVat.reason === "export" && !sellerVatId) {
        return "E-Rechnung unvollständig (EN 16931, BR-G-2): Für eine Ausfuhrlieferung braucht die E-Rechnung Ihre USt-IdNr. Tragen Sie sie in den Einstellungen ein.";
    }
    if (zeroVat.reason === "outside_scope") {
        // BR-O-11 to BR-O-14: this category cannot be combined with taxed lines.
        if ((invoice.items || []).some((item) => Number(item.tax_rate_percent) > 0)) {
            return "E-Rechnung unvollständig (EN 16931, BR-O-11): Nicht steuerbare Leistungen brauchen eine eigene Rechnung ohne Positionen mit Umsatzsteuer.";
        }
        // BR-O-02 forbids the VAT IDs, so BR-CO-26 needs another seller identifier.
        const sellerIdentifier = invoice.e_invoice?.seller_identifier || company.seller_identifier;
        if (!trimmed(company.tax_number) && !trimmed(sellerIdentifier?.value)) {
            return "E-Rechnung unvollständig (EN 16931, BR-CO-26): Für nicht steuerbare Leistungen braucht die E-Rechnung Ihre Steuernummer. Tragen Sie sie in den Einstellungen ein.";
        }
    }
    return null;
}

function partyIdentifierXml(id?: PartyIdentifier): string {
    if (!id?.value) return "";
    return id.scheme
        ? `<ram:GlobalID schemeID="${escapeXml(id.scheme)}">${escapeXml(id.value)}</ram:GlobalID>`
        : `<ram:ID>${escapeXml(id.value)}</ram:ID>`;
}

type CiiProfile = "xrechnung" | "zugferd";

function generateCiiInvoiceXml(
    invoice: Invoice,
    company: Company,
    client: Partial<Client>,
    profile: CiiProfile
): string {
    const issueDate = (invoice.issue_date || localIsoDate())
        .slice(0, 10)
        .replace(/-/g, "");
    const dueDate = invoice.due_date
        ? invoice.due_date.slice(0, 10).replace(/-/g, "")
        : "";
    const deliveryDate = (invoice.delivery_date || invoice.issue_date || localIsoDate())
        .slice(0, 10)
        .replace(/-/g, "");
    const deliveryDateUntil = invoice.delivery_date_until
        ? invoice.delivery_date_until.slice(0, 10).replace(/-/g, "")
        : "";

    const billingPeriodXml = invoice.delivery_date && deliveryDateUntil
        ? `<ram:BillingSpecifiedPeriod><ram:StartDateTime><udt:DateTimeString format="102">${deliveryDate}</udt:DateTimeString></ram:StartDateTime><ram:EndDateTime><udt:DateTimeString format="102">${deliveryDateUntil}</udt:DateTimeString></ram:EndDateTime></ram:BillingSpecifiedPeriod>`
        : "";

    const iban = (company.bank_iban || "").replace(/\s+/g, "");
    const bic = (company.bank_bic || "").replace(/\s+/g, "");

    const paymentMeansXml = iban
        ? `<ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount>
          <ram:IBANID>${escapeXml(iban)}</ram:IBANID>
          <ram:AccountName>${escapeXml(company.name)}</ram:AccountName>
        </ram:PayeePartyCreditorFinancialAccount>
        ${bic ? `<ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>${escapeXml(bic)}</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution>` : ""}
      </ram:SpecifiedTradeSettlementPaymentMeans>`
        : `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>1</ram:TypeCode></ram:SpecifiedTradeSettlementPaymentMeans>`;

    const termsText = eInvoicePaymentTerms(invoice, invoice.payment_terms || company.payment_terms_default || "");
    const paymentTermsXml =
        dueDate || termsText
            ? `<ram:SpecifiedTradePaymentTerms>${termsText ? `<ram:Description>${escapeXml(termsText)}</ram:Description>` : ""}${dueDate ? `<ram:DueDateDateTime><udt:DateTimeString format="102">${dueDate}</udt:DateTimeString></ram:DueDateDateTime>` : ""}</ram:SpecifiedTradePaymentTerms>`
            : "";

    // Match web export semantics: discounted net prices and one tax group per rate.
    // Discount-line handling (EN 16931 / XRechnung 3.0.2 / KoSIT 1.6.3):
    // - Lines flagged `is_discount: true` with negative net amount are emitted as document-level
    //   `ram:SpecifiedTradeAllowanceCharge` (ChargeIndicator=false, BT-92..98) with matching
    //   `AllowanceTotalAmount` (BT-107) whenever at least one regular line item remains (BR-16).
    // - Other negative-amount lines (e.g. negative price or negative quantity) are emitted as
    //   normal `IncludedSupplyChainTradeLineItem` with a positive `NetPriceProductTradePrice/ChargeAmount`
    //   (EN 16931 BR-27 forbids negative BT-146) and negative `BilledQuantity` so
    //   `BilledQuantity * ChargeAmount = LineTotalAmount` (PEPPOL-EN16931-R120).
    const round = (value: number) => {
        const r = Math.round((value + Number.EPSILON) * 100) / 100;
        return r === 0 ? 0 : r;
    };

    // Gross price entry (price_mode "gross"): the gross line totals are authoritative, the XML
    // carries their net part per line and the VAT per rate is Σ gross − Σ net (as stored).
    // § 13b UStG: every line is category AE at 0 %, prices are net.
    const isReverseCharge = isReverseChargeInvoice(invoice, company);
    const isGrossMode = !company.is_small_business && !isReverseCharge && normalizePriceMode(invoice.price_mode) === "gross";
    // Why the remaining 0 % lines carry no VAT; without a stored reason they stay "Z".
    const zeroVat: ZeroVatCategory = zeroVatCategory(effectiveZeroVat(invoice, company));
    const isOutsideScope = zeroVat.code === "O";
    const rawItems = invoice.items || [];
    const preparedItems = rawItems.map((item) => {
        let qty = Number(item.quantity) || 0;
        let price = Number(item.price) || 0;
        if (qty < 0 && price > 0) {
            qty = Math.abs(qty);
            price = -price;
        }
        const discountPct = item.discount_percent ?? 0;
        const vatRate = company.is_small_business || isReverseCharge ? 0 : (item.tax_rate_percent ?? 0);
        const vatCategory = company.is_small_business ? "E" : isReverseCharge ? "AE" : (vatRate === 0 ? zeroVat.code : "S");
        if (isGrossMode) {
            const line = lineAmounts({ quantity: qty, price, tax_rate_percent: vatRate, discount_percent: discountPct }, "gross");
            const lineNet = line.net;
            const lineGross = line.gross ?? lineNet;
            // Net unit price that gives exactly the line net (BilledQuantity × ChargeAmount = LineTotalAmount).
            const unitNet = qty ? lineNet / qty : 0;
            return { item, qty, price, unitNet, lineNet, lineGross, vatRate, vatCategory };
        }
        const unitNet = price * (1 - discountPct / 100);
        const lineNet = round(qty * unitNet);
        return { item, qty, price, unitNet, lineNet, lineGross: 0, vatRate, vatCategory };
    });

    const hasRegularLine = preparedItems.some((p) => !(p.item.is_discount && p.lineNet < 0));
    const docAllowances = hasRegularLine
        ? preparedItems.filter((p) => Boolean(p.item.is_discount) && p.lineNet < 0)
        : [];
    const lineEntries = hasRegularLine
        ? preparedItems.filter((p) => !(Boolean(p.item.is_discount) && p.lineNet < 0))
        : preparedItems;

    const groups = new Map<number, { net: number; gross: number; tax: number; category: string }>();
    for (const entry of lineEntries) {
        const group = groups.get(entry.vatRate) || { net: 0, gross: 0, tax: 0, category: entry.vatCategory };
        group.net = round(group.net + entry.lineNet);
        group.gross = round(group.gross + entry.lineGross);
        groups.set(entry.vatRate, group);
    }
    for (const allowance of docAllowances) {
        const group = groups.get(allowance.vatRate) || { net: 0, gross: 0, tax: 0, category: allowance.vatCategory };
        // allowance.lineNet is negative, reducing the VAT basis amount (BT-116) for this tax rate.
        group.net = round(group.net + allowance.lineNet);
        group.gross = round(group.gross + allowance.lineGross);
        groups.set(allowance.vatRate, group);
    }
    for (const [rate, group] of groups) {
        group.tax = isGrossMode ? round(group.gross - group.net) : round((group.net * rate) / 100);
    }

    const lineTotalSum = round(lineEntries.reduce((acc, e) => acc + e.lineNet, 0));
    const allowanceTotalSum = round(docAllowances.reduce((acc, a) => acc + Math.abs(a.lineNet), 0));
    const taxBasisTotalSum = round(lineTotalSum - allowanceTotalSum);
    const taxTotalSum = round([...groups.values()].reduce((acc, g) => acc + g.tax, 0));
    const grandTotalSum = round(taxBasisTotalSum + taxTotalSum);
    const totalPrepaidSum = round(
        (invoice.prepayments || []).reduce(
            (acc, p) => acc + (Number.isFinite(p?.amount) && p.amount > 0 ? round(p.amount) : 0),
            0,
        ),
    );
    const duePayableSum = round(grandTotalSum - totalPrepaidSum);

    // EN 16931 standard credit note representation: TypeCode 381 with positive amounts.
    const isCreditNote = invoice.document_type === "credit_note";
    const documentTypeCode = isCreditNote ? "381" : "380";
    const precedingInvNumber = trimmed(invoice.preceding_invoice_number);
    const precedingInvDate = invoice.preceding_invoice_date
        ? invoice.preceding_invoice_date.slice(0, 10).replace(/-/g, "")
        : "";
    const invoiceReferencedDocXml = precedingInvNumber
        ? `<ram:InvoiceReferencedDocument>
        <ram:IssuerAssignedID>${escapeXml(precedingInvNumber)}</ram:IssuerAssignedID>${precedingInvDate ? `\n        <ram:FormattedIssueDateTime><qdt:DateTimeString format="102">${precedingInvDate}</qdt:DateTimeString></ram:FormattedIssueDateTime>` : ""}
      </ram:InvoiceReferencedDocument>`
        : "";

    const exemptionOf = (category: string): { reasonText?: string; reasonCode?: string } => {
        if (company.is_small_business) return { reasonText: "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet." };
        if (isReverseCharge) return { reasonText: REVERSE_CHARGE_EXEMPTION_REASON, reasonCode: "VATEX-EU-AE" };
        return category === zeroVat.code ? zeroVat : {};
    };
    const headerTaxXml = [...groups].map(([rate, group]) => `<ram:ApplicableTradeTax>
        <ram:CalculatedAmount>${group.tax.toFixed(2)}</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>
        ${exemptionOf(group.category).reasonText ? `<ram:ExemptionReason>${escapeXml(exemptionOf(group.category).reasonText)}</ram:ExemptionReason>` : ''}
        <ram:BasisAmount>${group.net.toFixed(2)}</ram:BasisAmount>
        <ram:CategoryCode>${group.category}</ram:CategoryCode>${exemptionOf(group.category).reasonCode ? `
        <ram:ExemptionReasonCode>${exemptionOf(group.category).reasonCode}</ram:ExemptionReasonCode>` : ''}
        <ram:RateApplicablePercent>${rate}</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>`).join('\n');

    // BR-O-05 and BR-O-06: no rate on lines and allowances outside the scope of VAT.
    const rateXml = (category: string, rate: number) => category === "O"
        ? ""
        : `\n          <ram:RateApplicablePercent>${rate}</ram:RateApplicablePercent>`;
    const docAllowancesXml = docAllowances.map((a) => `<ram:SpecifiedTradeAllowanceCharge>
        <ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator>
        <ram:ActualAmount>${Math.abs(a.lineNet).toFixed(2)}</ram:ActualAmount>
        <ram:Reason>${escapeXml(a.item.description || "Rabatt")}</ram:Reason>
        <ram:CategoryTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>${a.vatCategory}</ram:CategoryCode>${rateXml(a.vatCategory, a.vatRate)}
        </ram:CategoryTradeTax>
      </ram:SpecifiedTradeAllowanceCharge>`).join("\n      ");

    // Line items
    const lineItemsXml = lineEntries.map((entry, index) => {
        const { item, vatRate, vatCategory, lineNet } = entry;
        // BR-27: NetPriceProductTradePrice/ChargeAmount (BT-146) must not be negative.
        // Express negative lines via positive ChargeAmount and negative BilledQuantity.
        const isNegativeLine = entry.unitNet < 0;
        const xmlChargeAmount = Math.abs(entry.unitNet);
        const xmlQuantity = isNegativeLine ? -Math.abs(entry.qty) : entry.qty;
        const itemDeliveryDate = item.delivery_date ? item.delivery_date.slice(0, 10).replace(/-/g, "") : "";
        const itemDeliveryUntil = item.delivery_date_until ? item.delivery_date_until.slice(0, 10).replace(/-/g, "") : "";
        // EN 16931 CII-SR-170: line-level ActualDeliverySupplyChainEvent is not allowed.
        // Line dates belong in BillingSpecifiedPeriod (BG-26). A single date is enough (BR-CO-20).
        const itemPeriodParts = [
            itemDeliveryDate
                ? `<ram:StartDateTime><udt:DateTimeString format="102">${itemDeliveryDate}</udt:DateTimeString></ram:StartDateTime>`
                : "",
            itemDeliveryUntil
                ? `<ram:EndDateTime><udt:DateTimeString format="102">${itemDeliveryUntil}</udt:DateTimeString></ram:EndDateTime>`
                : "",
        ].filter(Boolean);
        const itemPeriodXml = itemPeriodParts.length
            ? `<ram:BillingSpecifiedPeriod>${itemPeriodParts.join("")}</ram:BillingSpecifiedPeriod>`
            : "";

        // LineTradeSettlementType: ApplicableTradeTax, then BillingSpecifiedPeriod.
        return `
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument>
        <ram:LineID>${index + 1}</ram:LineID>
      </ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>
        <ram:Name>${escapeXml(item.description)}</ram:Name>${item.long_description?.trim() ? `
        <ram:Description>${escapeXml(item.long_description.trim())}</ram:Description>` : ""}
      </ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:NetPriceProductTradePrice>
          <ram:ChargeAmount>${xmlChargeAmount.toFixed(6)}</ram:ChargeAmount>
        </ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery>
        <ram:BilledQuantity unitCode="${unitCode(item.unit_of_measure)}">${xmlQuantity}</ram:BilledQuantity>
      </ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>${vatCategory}</ram:CategoryCode>${rateXml(vatCategory, vatRate)}
        </ram:ApplicableTradeTax>${itemPeriodXml ? `\n        ${itemPeriodXml}` : ""}
        <ram:SpecifiedTradeSettlementLineMonetarySummation>
          <ram:LineTotalAmount>${lineNet.toFixed(2)}</ram:LineTotalAmount>
        </ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>`;
    }).join("");

    // BT-10 BuyerReference precedence: a client's Leitweg-ID wins for public-sector buyers;
    // otherwise an explicit invoice buyer_reference (Aktenzeichen/Käuferreferenz) is used
    // before falling back to "N/A" (XRechnung only).
    const leitwegId = trimmed(client.leitweg_id);
    const invBuyerRef = trimmed(invoice.buyer_reference);
    const effectiveBuyerRef = leitwegId || invBuyerRef;
    const buyerReference = effectiveBuyerRef
        ? `<ram:BuyerReference>${escapeXml(effectiveBuyerRef)}</ram:BuyerReference>`
        : profile === "xrechnung"
            ? `<ram:BuyerReference>N/A</ram:BuyerReference>`
            : "";

    // Optional CII HeaderTradeAgreement references in strict XSD order:
    // BuyerOrderReferencedDocument (BT-13) -> ContractReferencedDocument (BT-12) -> SpecifiedProcuringProject (BT-11).
    const poRef = trimmed(invoice.purchase_order_ref);
    const contractRef = trimmed(invoice.contract_ref);
    const projectRef = trimmed(invoice.project_ref);
    const agreementRefsXml = [
        poRef
            ? `<ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>${escapeXml(poRef)}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>`
            : "",
        contractRef
            ? `<ram:ContractReferencedDocument><ram:IssuerAssignedID>${escapeXml(contractRef)}</ram:IssuerAssignedID></ram:ContractReferencedDocument>`
            : "",
        projectRef
            ? `<ram:SpecifiedProcuringProject><ram:ID>${escapeXml(projectRef)}</ram:ID><ram:Name>${escapeXml(projectRef)}</ram:Name></ram:SpecifiedProcuringProject>`
            : "",
    ].filter(Boolean).join("\n      ");

    const contextXml = profile === "xrechnung"
        ? `<rsm:ExchangedDocumentContext>
    <ram:BusinessProcessSpecifiedDocumentContextParameter>
      <ram:ID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</ram:ID>
    </ram:BusinessProcessSpecifiedDocumentContextParameter>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>`
        : `<rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>`;

    const invEInvoice = parseEInvoiceData(invoice.e_invoice);
    const sellerIdFromCompany = parseIdentifier(company.seller_identifier);
    const buyerIdFromClient = parseIdentifier(client.buyer_identifier);
    const effectiveSellerId = invEInvoice.seller_identifier || sellerIdFromCompany;
    // BT-46 occurs once: an identifier entered for the e-invoice goes before the customer number.
    const customerNumber = trimmed(client.customer_number);
    const effectiveBuyerId = invEInvoice.buyer_identifier || buyerIdFromClient || (customerNumber ? { value: customerNumber } : undefined);
    // BR-IC-12: an intra-Community supply states where the goods went; without a
    // separate delivery location that is the customer's address.
    const deliveryLocation: DeliveryLocation | undefined = invEInvoice.delivery ?? (zeroVat.code === "K"
        ? {
            name: client.name || "",
            street: client.address_line1 || "",
            postal_code: client.postal_code || "",
            city: client.city || "",
            country: countryCode(client.country),
        }
        : undefined);

    // BR-O-02: no VAT IDs when the supply is outside the scope of VAT.
    const sellerVatId = isOutsideScope ? "" : trimmed(company.vat_id);
    const buyerVatId = isOutsideScope ? "" : client.vat_id;
    const sellerTaxNumber = trimmed(company.tax_number);
    // schemeID FC is BT-32 only. Emit explicit BT-29 (GlobalID/ID) when configured,
    // or repeat the Steuernummer as BT-29 when BT-31 is absent (BR-CO-26).
    const sellerIdentifierXml = effectiveSellerId
        ? `${partyIdentifierXml(effectiveSellerId)}\n        `
        : (!sellerVatId && sellerTaxNumber
            ? `<ram:ID>${escapeXml(sellerTaxNumber)}</ram:ID>\n        `
            : "");
    const buyerIdentifierXml = effectiveBuyerId
        ? `${partyIdentifierXml(effectiveBuyerId)}\n        `
        : "";
    // BT-33 (additional legal information) and BT-30 (legal registration identifier, without a
    // scheme: German registers are not in ISO 6523), in TradePartyType order after the name.
    const registerCourt = trimmed(company.register_court);
    const registerNumber = trimmed(company.commercial_register_number);
    const sellerLegalXml = [
        registerCourt ? `\n        <ram:Description>${escapeXml(registerCourt)}</ram:Description>` : "",
        registerNumber ? `\n        <ram:SpecifiedLegalOrganization><ram:ID>${escapeXml(registerNumber)}</ram:ID></ram:SpecifiedLegalOrganization>` : "",
    ].join("");
    // BT-16 despatch advice reference (Lieferschein-Nr.), after the delivery event in CII order.
    const deliveryNoteRef = trimmed(invoice.delivery_note_ref);
    const despatchAdviceXml = deliveryNoteRef
        ? `\n      <ram:DespatchAdviceReferencedDocument><ram:IssuerAssignedID>${escapeXml(deliveryNoteRef)}</ram:IssuerAssignedID></ram:DespatchAdviceReferencedDocument>`
        : "";
    const shipToTradePartyXml = deliveryLocation
        ? `<ram:ShipToTradeParty>
        ${deliveryLocation.identifier ? `${partyIdentifierXml(deliveryLocation.identifier)}\n        ` : ""}<ram:Name>${escapeXml(deliveryLocation.name)}</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>${escapeXml(deliveryLocation.postal_code)}</ram:PostcodeCode>
          <ram:LineOne>${escapeXml(deliveryLocation.street)}</ram:LineOne>
          <ram:CityName>${escapeXml(deliveryLocation.city)}</ram:CityName>
          <ram:CountryID>${countryCode(deliveryLocation.country)}</ram:CountryID>
        </ram:PostalTradeAddress>
      </ram:ShipToTradeParty>\n      `
        : "";

    return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice
  xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">

  ${contextXml}

  <rsm:ExchangedDocument>
    <ram:ID>${escapeXml(invoice.invoice_number)}</ram:ID>
    <ram:TypeCode>${documentTypeCode}</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">${issueDate}</udt:DateTimeString>
    </ram:IssueDateTime>
    ${invoice.notes ? `<ram:IncludedNote><ram:Content>${escapeXml(invoice.notes)}</ram:Content></ram:IncludedNote>` : ""}
  </rsm:ExchangedDocument>

  <rsm:SupplyChainTradeTransaction>
    ${lineItemsXml}

    <ram:ApplicableHeaderTradeAgreement>
      ${buyerReference}

      <ram:SellerTradeParty>
        ${sellerIdentifierXml}<ram:Name>${escapeXml(company.name)}</ram:Name>${sellerLegalXml}
        <ram:DefinedTradeContact>
          <ram:PersonName>${escapeXml(company.name)}</ram:PersonName>
          ${company.phone ? `<ram:TelephoneUniversalCommunication><ram:CompleteNumber>${escapeXml(company.phone)}</ram:CompleteNumber></ram:TelephoneUniversalCommunication>` : ""}
          ${company.email?.trim() ? `<ram:EmailURIUniversalCommunication><ram:URIID>${escapeXml(company.email.trim())}</ram:URIID></ram:EmailURIUniversalCommunication>` : ""}
        </ram:DefinedTradeContact>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>${escapeXml(company.postal_code || "")}</ram:PostcodeCode>
          <ram:LineOne>${escapeXml(company.address_line1 || "")}</ram:LineOne>
          <ram:CityName>${escapeXml(company.city || "")}</ram:CityName>
          <ram:CountryID>${countryCode(company.country)}</ram:CountryID>
        </ram:PostalTradeAddress>
        ${company.email?.trim() ? `<ram:URIUniversalCommunication><ram:URIID schemeID="EM">${escapeXml(company.email.trim())}</ram:URIID></ram:URIUniversalCommunication>` : (sellerVatId ? `<ram:URIUniversalCommunication><ram:URIID schemeID="9930">${escapeXml(sellerVatId.replace(/\s+/g, ""))}</ram:URIID></ram:URIUniversalCommunication>` : "")}
        ${sellerVatId ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${escapeXml(sellerVatId.replace(/\s+/g, ""))}</ram:ID></ram:SpecifiedTaxRegistration>` : ""}
        ${sellerTaxNumber ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">${escapeXml(sellerTaxNumber)}</ram:ID></ram:SpecifiedTaxRegistration>` : ""}
      </ram:SellerTradeParty>

      <ram:BuyerTradeParty>
        ${buyerIdentifierXml}<ram:Name>${escapeXml(client.name)}</ram:Name>
        ${client.contact_person || client.phone || client.email?.trim() ? `<ram:DefinedTradeContact>
          <ram:PersonName>${escapeXml(client.contact_person || client.name)}</ram:PersonName>
          ${client.phone ? `<ram:TelephoneUniversalCommunication><ram:CompleteNumber>${escapeXml(client.phone)}</ram:CompleteNumber></ram:TelephoneUniversalCommunication>` : ""}
          ${client.email?.trim() ? `<ram:EmailURIUniversalCommunication><ram:URIID>${escapeXml(client.email.trim())}</ram:URIID></ram:EmailURIUniversalCommunication>` : ""}
        </ram:DefinedTradeContact>` : ""}
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>${escapeXml(client.postal_code || "")}</ram:PostcodeCode>
          <ram:LineOne>${escapeXml(client.address_line1 || "")}</ram:LineOne>
          <ram:CityName>${escapeXml(client.city || "")}</ram:CityName>
          <ram:CountryID>${countryCode(client.country)}</ram:CountryID>
        </ram:PostalTradeAddress>
        ${client.email?.trim() ? `<ram:URIUniversalCommunication><ram:URIID schemeID="EM">${escapeXml(client.email.trim())}</ram:URIID></ram:URIUniversalCommunication>` : (client.leitweg_id ? `<ram:URIUniversalCommunication><ram:URIID schemeID="0204">${escapeXml(client.leitweg_id)}</ram:URIID></ram:URIUniversalCommunication>` : (buyerVatId ? `<ram:URIUniversalCommunication><ram:URIID schemeID="9930">${escapeXml(buyerVatId.replace(/\s+/g, ""))}</ram:URIID></ram:URIUniversalCommunication>` : ""))}
        ${buyerVatId ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${escapeXml(buyerVatId)}</ram:ID></ram:SpecifiedTaxRegistration>` : ""}
      </ram:BuyerTradeParty>${agreementRefsXml ? `\n      ${agreementRefsXml}` : ""}
    </ram:ApplicableHeaderTradeAgreement>

    <ram:ApplicableHeaderTradeDelivery>
      ${shipToTradePartyXml}<ram:ActualDeliverySupplyChainEvent>
        <ram:OccurrenceDateTime>
          <udt:DateTimeString format="102">${deliveryDate}</udt:DateTimeString>
        </ram:OccurrenceDateTime>
      </ram:ActualDeliverySupplyChainEvent>${despatchAdviceXml}
    </ram:ApplicableHeaderTradeDelivery>

    <ram:ApplicableHeaderTradeSettlement>
      <ram:PaymentReference>${escapeXml(invoice.invoice_number)}</ram:PaymentReference>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      ${paymentMeansXml}
      ${headerTaxXml}
      ${billingPeriodXml}
      ${docAllowancesXml}
      ${paymentTermsXml}

      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${lineTotalSum.toFixed(2)}</ram:LineTotalAmount>
        ${allowanceTotalSum > 0 ? `<ram:AllowanceTotalAmount>${allowanceTotalSum.toFixed(2)}</ram:AllowanceTotalAmount>` : ""}
        <ram:TaxBasisTotalAmount>${taxBasisTotalSum.toFixed(2)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">${taxTotalSum.toFixed(2)}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${grandTotalSum.toFixed(2)}</ram:GrandTotalAmount>
        ${totalPrepaidSum > 0 ? `<ram:TotalPrepaidAmount>${totalPrepaidSum.toFixed(2)}</ram:TotalPrepaidAmount>` : ""}
        <ram:DuePayableAmount>${duePayableSum.toFixed(2)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>${invoiceReferencedDocXml ? `\n      ${invoiceReferencedDocXml}` : ""}
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;
}

/**
 * Generates EN 16931 / XRechnung 3.0 valid CII XML
 */
export function generateXRechnungXML(
    invoice: Invoice,
    company: Company,
    client: Partial<Client>
): string {
    return generateCiiInvoiceXml(invoice, company, client, "xrechnung");
}

/**
 * Generates ZUGFeRD 2.3 / Factur-X 1.07 (EN 16931 profile) CII XML
 */
export function generateZugferdXML(
    invoice: Invoice,
    company: Company,
    client: Partial<Client>
): string {
    return generateCiiInvoiceXml(invoice, company, client, "zugferd");
}

/**
 * Generates DATEV-compliant ASCII / CSV export for German tax advisors
 */
/** DATEV booking batch of issued invoices and credit notes. Drafts are not invoices yet and are left out. */
export function generateDatevExport(invoices: Invoice[], company: Company): string {
    const today = localIsoDate().replace(/-/g, "");
    
    // Header record (DATEV Format EXTF 700)
    const header = [
        `"EXTF"`, 700, 21, `"Buchungsstapel"`, 1,
        `"${today}"`, `""`, `""`, `"RECHLY DESKTOP"`, `""`,
        `"${(company.name || "").slice(0, 25)}"`, `""`, 10000, 99999,
        `"${today.slice(0, 4)}0101"`, 4, `"WJ Beginn"`, `""`, 0, 0, `"EUR"`
    ].join(";");

    // Column definitions
    const columns = [
        "Umsatz (ohne Soll/Haben-Kz)",
        "Soll/Haben-Kennzeichen",
        "WKZ",
        "Konto",
        "Gegenkonto",
        "BU-Schlüssel",
        "Belegdatum",
        "Belegfeld 1",
        "Buchungstext",
        "Festschreibung"
    ].map(c => `"${c}"`).join(";");

    const rows = invoices.filter(inv => isInvoiceLocked(inv)).map(inv => {
        const amount = (inv.total_gross || 0).toFixed(2).replace(".", ",");
        const date = (inv.issue_date || "").slice(0, 10).replace(/-/g, "").slice(4); // MMDD
        const invNum = (inv.invoice_number || "").slice(0, 36);
        const isCredit = inv.document_type === "credit_note";
        const text = `${isCredit ? "Gutschrift" : "Rechnung"} ${invNum}`.slice(0, 60);

        // Standard SKR03: Erlöskonto 8400 (19% USt), 8195 (Kleinunternehmer) or 8337 (§ 13b UStG,
        // Leistungsempfänger schuldet die Steuer), Gegenkonto 10000 (Forderungen)
        const revenueAccount = company.is_small_business ? "8195" : isReverseChargeInvoice(inv, company) ? "8337" : "8400";
        const debtorAccount = "10000";

        return [
            amount,
            isCredit ? `"H"` : `"S"`,
            `"EUR"`,
            debtorAccount,
            revenueAccount,
            `""`,
            date,
            `"${invNum}"`,
            `"${text}"`,
            "1"
        ].join(";");
    });

    return [header, columns, ...rows].join("\r\n");
}
