import { T } from "./i18n";
import { isZeroVatReason, type ZeroVat } from "./zeroVat";

export interface PartyIdentifier {
    value: string;
    scheme?: "0088";
}

export interface DeliveryLocation {
    name: string;
    street: string;
    postal_code: string;
    city: string;
    country: string;
    identifier?: PartyIdentifier;
}

export interface EInvoiceData {
    buyer_identifier?: PartyIdentifier;
    seller_identifier?: PartyIdentifier;
    delivery_locations?: DeliveryLocation[];
    delivery?: DeliveryLocation;
    /** Why lines carry 0 % VAT (same shape as in Rechly Web). § 13b UStG is the invoice's own flag. */
    zero_vat?: ZeroVat;
}

export class IdentifierValidationError extends Error {}

export const ISO_COUNTRY_CODES: readonly string[] = Object.freeze(
    "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
        " ",
    ),
);
const ISO_COUNTRIES = new Set(ISO_COUNTRY_CODES);

/**
 * Client country (ISO 3166-1 alpha-2). Missing values count as DE, as for
 * existing clients created before the field existed.
 */
export function parseCountryCode(value: unknown): string {
    if (value === undefined || value === null) return "DE";
    if (typeof value !== "string") throw new IdentifierValidationError(T("Land: ISO-Ländercode (z. B. DE, AT, CH) erforderlich."));
    const code = value.trim().toUpperCase();
    if (!code) return "DE";
    if (!ISO_COUNTRIES.has(code)) {
        throw new IdentifierValidationError(T("Land: Bitte ein gültiges Land auswählen (ISO-Ländercode, z. B. DE, AT, CH)."));
    }
    return code;
}

export function validGTIN(value: string): boolean {
    if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(value)) return false;
    let sum = 0;
    for (let i = value.length - 2, weight = 3; i >= 0; i--, weight = 4 - weight) {
        sum += Number(value[i]) * weight;
    }
    return (10 - (sum % 10)) % 10 === Number(value.at(-1));
}

export function parseGTIN(value: unknown): string | undefined {
    if (value === undefined || value === null || value === "") return undefined;
    if (typeof value !== "string" || !validGTIN(value.trim())) {
        throw new IdentifierValidationError(
            T("GTIN: 8, 12, 13 oder 14 Ziffern mit gültiger Prüfziffer erforderlich."),
        );
    }
    return value.trim();
}

function asObject(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new IdentifierValidationError(T("Ungültige E-Rechnungsdaten."));
    }
    return value as Record<string, unknown>;
}

function cleanString(value: unknown, max = 200): string {
    if (value === undefined || value === null) return "";
    if (
        typeof value !== "string" ||
        value.length > max ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)
    ) {
        throw new IdentifierValidationError(T("Ungültiger oder zu langer Text."));
    }
    return value.trim();
}

export function parseIdentifier(value: unknown): PartyIdentifier | undefined {
    if (value === undefined || value === null) return undefined;
    const data = asObject(value);
    const id = cleanString(data.value);
    if (!id) return undefined;
    const scheme = cleanString(data.scheme);
    if (scheme && scheme !== "0088") {
        throw new IdentifierValidationError(
            T("Unterstütztes Schema: GLN (0088) oder ohne Schema."),
        );
    }
    if (scheme === "0088" && (id.length !== 13 || !validGTIN(id))) {
        throw new IdentifierValidationError(
            T("GLN: 13 Ziffern mit gültiger Prüfziffer erforderlich."),
        );
    }
    return { value: id, ...(scheme ? { scheme: "0088" as const } : {}) };
}

export function parseDeliveryLocation(value: unknown): DeliveryLocation {
    const data = asObject(value);
    const identifier = parseIdentifier(data.identifier);
    const location: DeliveryLocation = {
        name: cleanString(data.name),
        street: cleanString(data.street),
        postal_code: cleanString(data.postal_code, 20),
        city: cleanString(data.city),
        country: cleanString(data.country, 2).toUpperCase(),
        ...(identifier ? { identifier } : {}),
    };
    if (
        !location.name ||
        !location.street ||
        !location.postal_code ||
        !location.city ||
        !ISO_COUNTRIES.has(location.country)
    ) {
        throw new IdentifierValidationError(
            T("Lieferort: Name, Straße, PLZ, Ort und zweistelliges Länderkürzel erforderlich."),
        );
    }
    return location;
}

export function parseDeliveryLocations(value: unknown): DeliveryLocation[] | undefined {
    if (value === undefined || value === null) return undefined;
    if (!Array.isArray(value)) {
        throw new IdentifierValidationError(T("Lieferorte müssen eine Liste sein."));
    }
    const parsed = value.map(parseDeliveryLocation);
    if (JSON.stringify(parsed).length > 16000) {
        throw new IdentifierValidationError(
            T("E-Rechnungsdaten überschreiten 16000 Zeichen."),
        );
    }
    return parsed.length ? parsed : undefined;
}

function parseZeroVat(value: unknown): ZeroVat {
    const data = asObject(value);
    if (!isZeroVatReason(data.reason)) {
        throw new IdentifierValidationError(T("Ungültiger Grund für 0 % Umsatzsteuer."));
    }
    const note = data.reason === "exempt" ? cleanString(data.note) : "";
    return { reason: data.reason, ...(note ? { note } : {}) };
}

export function parseEInvoiceData(value: unknown): EInvoiceData {
    if (value === undefined || value === null) return {};
    const data = asObject(value);
    const result: EInvoiceData = {};
    const buyer = parseIdentifier(data.buyer_identifier);
    const seller = parseIdentifier(data.seller_identifier);
    if (buyer) result.buyer_identifier = buyer;
    if (seller) result.seller_identifier = seller;
    if (data.zero_vat != null) result.zero_vat = parseZeroVat(data.zero_vat);
    if (data.delivery != null) result.delivery = parseDeliveryLocation(data.delivery);
    if (data.delivery_locations != null) {
        if (!Array.isArray(data.delivery_locations)) {
            throw new IdentifierValidationError(T("Lieferorte müssen eine Liste sein."));
        }
        result.delivery_locations = data.delivery_locations.map(parseDeliveryLocation);
    }
    if (JSON.stringify(result).length > 16000) {
        throw new IdentifierValidationError(
            T("E-Rechnungsdaten überschreiten 16000 Zeichen."),
        );
    }
    return result;
}

/** Plain human-readable party identifier for PDFs (never prints "0088" or "BT-xx"). */
export function formatPartyIdentifierText(id?: PartyIdentifier | null): string {
    if (!id?.value) return "";
    return id.scheme === "0088" ? `GLN: ${id.value}` : T('Kennung: {0}', [id.value]);
}

/** Plain human-readable delivery location line for PDFs (never prints "0088" or "BT-xx"). */
export function formatDeliveryLocationText(delivery?: DeliveryLocation | null): string {
    if (!delivery) return "";
    const parts = [
        delivery.name,
        delivery.street,
        `${delivery.postal_code} ${delivery.city}`.trim(),
        delivery.country && delivery.country !== "DE" ? delivery.country : "",
    ].filter(Boolean);
    const base = parts.join(", ");
    if (!delivery.identifier?.value) return base;
    const idLabel = formatPartyIdentifierText(delivery.identifier);
    return `${base} (${idLabel})`;
}
