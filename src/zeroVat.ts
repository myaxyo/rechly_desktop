/**
 * Main-process access to the shared 0 % VAT reasons in ui/zeroVat.js. No
 * Electron dependency, so unit tests can use it directly.
 */
import path from "node:path";
import type { Company, Invoice } from "./types";

export type ZeroVatReason = "reverse_charge" | "intra_eu_supply" | "export" | "outside_scope" | "zero_rated" | "exempt";

export interface ZeroVat {
    reason: ZeroVatReason;
    /** Legal basis named by the user, e.g. "Steuerfrei nach § 4 Nr. 21 UStG". Only used with "exempt". */
    note?: string;
}

export interface ZeroVatCategory {
    code: "AE" | "K" | "G" | "O" | "Z" | "E";
    reasonText?: string;
    reasonCode?: string;
}

interface ZeroVatRuntime {
    ZERO_VAT_REASONS: ZeroVatReason[];
    isZeroVatReason(value: unknown): value is ZeroVatReason;
    effectiveZeroVat(
        invoice: Pick<Invoice, "items" | "e_invoice" | "reverse_charge">,
        company: Pick<Company, "is_small_business"> | null | undefined,
    ): ZeroVat | null;
    zeroVatCategory(zeroVat: ZeroVat | null | undefined): ZeroVatCategory;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const runtime: ZeroVatRuntime = require(path.join(__dirname, "..", "ui", "zeroVat.js"));

export const { ZERO_VAT_REASONS, effectiveZeroVat, zeroVatCategory } = runtime;
export const isZeroVatReason: (value: unknown) => value is ZeroVatReason = runtime.isZeroVatReason;
