/**
 * Main-process access to the shared price-mode math in ui/priceMode.js
 * (net or gross price entry, as in Rechly Web). No Electron dependency, so
 * unit tests can use it directly.
 */
import path from "node:path";
import type { InvoiceItem, PriceMode } from "./types";

export interface LineAmounts {
    quantity: number;
    rate: number;
    unitNet: number;
    unitGross: number;
    net: number;
    /** Line gross in gross mode; null in net mode (VAT is only computed per rate there). */
    gross: number | null;
}

export interface VatGroupTotals {
    rate: number;
    net: number;
    vat: number;
    gross: number;
}

export interface DocumentTotals {
    groups: VatGroupTotals[];
    subtotal: number;
    total_vat: number;
    total_gross: number;
}

type PriceItem = Pick<InvoiceItem, "quantity" | "price" | "tax_rate_percent" | "discount_percent">;

interface PriceRuntime {
    PRICE_MODES: PriceMode[];
    cents(value: number): number;
    round4(value: number): number;
    normalizePriceMode(value: unknown): PriceMode;
    grossUnitPrice(netPrice: number, rate: number): number;
    netUnitPriceFromGross(grossPrice: number, rate: number): number;
    displayUnitPrice(netPrice: number, rate: number, mode: unknown): number;
    lineAmounts(item: PriceItem, mode: unknown): LineAmounts;
    documentTotals(items: PriceItem[] | undefined, mode: unknown): DocumentTotals;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const runtime: PriceRuntime = require(path.join(__dirname, "..", "ui", "priceMode.js"));

export const {
    PRICE_MODES,
    normalizePriceMode,
    grossUnitPrice,
    netUnitPriceFromGross,
    displayUnitPrice,
    lineAmounts,
    documentTotals,
} = runtime;
