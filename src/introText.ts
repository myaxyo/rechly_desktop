import { T } from "./i18n";
export type IntroDocumentKind = "invoice" | "offer";

export const MAX_INTRO_TEXT_LENGTH = 1000;

export const DEFAULT_INTRO_TEXTS: Record<
    IntroDocumentKind,
    { wir: string; ich: string; none: string }
> = {
    invoice: {
        wir: "Sehr geehrte Damen und Herren, wir bedanken uns für Ihren Auftrag und stellen folgende Positionen in Rechnung:",
        ich: "Sehr geehrte Damen und Herren, ich bedanke mich für Ihren Auftrag und stelle folgende Positionen in Rechnung:",
        none: "",
    },
    offer: {
        wir: "Sehr geehrte Damen und Herren, vielen Dank für Ihre Anfrage. Gerne bieten wir Ihnen folgende Leistungen an:",
        ich: "Sehr geehrte Damen und Herren, vielen Dank für Ihre Anfrage. Gerne biete ich Ihnen folgende Leistungen an:",
        none: "",
    },
};

/**
 * Validates and normalizes an optional intro_text field.
 * - undefined / null => undefined (inherit default)
 * - "" (or whitespace-only) => "" (explicitly suppress intro text)
 * - non-empty string => trimmed, normalized newlines, max 1000 chars
 */
export function normalizeIntroText(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== "string") {
        throw new Error(T("Der Einleitungstext muss Text sein."));
    }
    const normalized = value.replace(/\r\n?/g, "\n").trim();
    if (normalized.length > MAX_INTRO_TEXT_LENGTH) {
        throw new Error(
            T('Der Einleitungstext darf maximal {0} Zeichen lang sein.', [MAX_INTRO_TEXT_LENGTH]),
        );
    }
    return normalized;
}

/**
 * Resolves the effective intro text for a document:
 * 1. Explicit document-level value (including "" for no intro)
 * 2. Company-level default for the document kind (including "" for no intro)
 * 3. Built-in German "Wir" fallback (preserves legacy output byte-identically)
 */
export function resolveIntroText(
    kind: IntroDocumentKind,
    docIntroText: string | null | undefined,
    company?: { intro_text_invoice?: string; intro_text_offer?: string },
): string {
    if (typeof docIntroText === "string") {
        return docIntroText.replace(/\r\n?/g, "\n").trim();
    }
    const companyDefault =
        kind === "offer" ? company?.intro_text_offer : company?.intro_text_invoice;
    if (typeof companyDefault === "string") {
        return companyDefault.replace(/\r\n?/g, "\n").trim();
    }
    return DEFAULT_INTRO_TEXTS[kind].wir;
}

/** Escapes HTML special characters and converts newlines to `<br>` for safe rendering. */
export function escapeHtmlText(value: unknown): string {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => {
        switch (ch) {
            case "&":
                return "&amp;";
            case "<":
                return "&lt;";
            case ">":
                return "&gt;";
            case '"':
                return "&quot;";
            case "'":
                return "&#39;";
            default:
                return ch;
        }
    });
}

export function formatIntroTextHtml(text: string): string {
    const cleaned = text.replace(/\r\n?/g, "\n").trim();
    if (!cleaned) return "";
    return escapeHtmlText(cleaned).replace(/\n/g, "<br>");
}
