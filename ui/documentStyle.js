/*
 * Rechly Desktop document options (renderer + main process).
 *
 * Accent colour, closing texts and the default payment term in days, as in
 * Rechly Web's "Rechnungsdesign" settings. Pure helpers without DOM or
 * Electron access, so templates, the settings screen, the main process and
 * unit tests share one implementation.
 *
 * Defaults keep existing documents unchanged: the default accent is the blue
 * the templates always used, there is no closing text, and the payment term
 * falls back to the number in the payment terms text, else 14 days.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RechlyDocStyle = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** The blue the templates have always printed with. */
  const DEFAULT_ACCENT_COLOR = '#2563eb';

  /** Longest closing text (characters), same limit as the intro text. */
  const MAX_CLOSING_TEXT_LENGTH = 1000;

  /** Longest payment term (days). */
  const PAYMENT_DAYS_MAX = 365;

  /** Payment term when nothing else is set (days). */
  const DEFAULT_PAYMENT_DAYS = 14;

  /**
   * Preset accent colours. Each one has a contrast of at least 4.5:1 on white,
   * so the title and the total stay readable in print. Names are German source
   * strings; the settings screen translates them with T().
   */
  const ACCENT_PRESETS = [
    { hex: '#2563eb', name: 'Blau' },
    { hex: '#0e7490', name: 'Petrol' },
    { hex: '#15803d', name: 'Grün' },
    { hex: '#9f1239', name: 'Bordeaux' },
    { hex: '#c2410c', name: 'Orange' },
    { hex: '#6d28d9', name: 'Violett' },
    { hex: '#374151', name: 'Anthrazit' },
  ];

  /** `#rrggbb` in lower case, or null for anything else. */
  function normalizeHexColor(value) {
    if (typeof value !== 'string') return null;
    const text = value.trim().toLowerCase();
    return /^#[0-9a-f]{6}$/.test(text) ? text : null;
  }

  function relativeLuminance(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  /** WCAG contrast ratio of a colour against white paper. */
  function contrastOnWhite(hex) {
    return 1.05 / (relativeLuminance(hex) + 0.05);
  }

  /** True for a valid hex colour that is readable as text on white (at least 4.5:1). */
  function isReadableAccent(value) {
    const hex = normalizeHexColor(value);
    return hex !== null && contrastOnWhite(hex) >= 4.5;
  }

  /** The colour to print with: the company's own if valid and readable, else the default blue. */
  function resolveAccentColor(company) {
    const hex = normalizeHexColor(company && company.accent_color);
    return hex && contrastOnWhite(hex) >= 4.5 ? hex : DEFAULT_ACCENT_COLOR;
  }

  /** True when the company picked a colour other than the default blue. */
  function hasCustomAccent(company) {
    return resolveAccentColor(company) !== DEFAULT_ACCENT_COLOR;
  }

  /**
   * A light or dark shade of the accent for backgrounds and borders. With the
   * default blue it returns the given fallback, so existing documents print
   * exactly as before.
   */
  function accentShade(company, percent, fallback, mixWith) {
    if (!hasCustomAccent(company)) return fallback;
    return `color-mix(in srgb, ${resolveAccentColor(company)} ${percent}%, ${mixWith || '#ffffff'})`;
  }

  function cleanText(value) {
    return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
  }

  /**
   * Closing text printed after the totals. Credit notes get none, because an
   * invoice or offer closing ("Vielen Dank für Ihren Auftrag") would be wrong there.
   * @param {'invoice'|'offer'|'credit_note'} kind
   */
  function resolveClosingText(kind, company) {
    if (!company || kind === 'credit_note') return '';
    return cleanText(kind === 'offer' ? company.closing_text_offer : company.closing_text_invoice);
  }

  /** A whole number of days from 0 to 365, or null. */
  function normalizePaymentDays(value) {
    if (value === null || value === undefined || value === '') return null;
    const days = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
    return Number.isSafeInteger(days) && days >= 0 && days <= PAYMENT_DAYS_MAX ? days : null;
  }

  /**
   * Days from a payment terms text such as "Zahlbar innerhalb von 30 Tagen ohne Abzug."
   * or "Payable within 7 days". "Sofort" counts as 0. Null when no sensible number is found.
   */
  function paymentDaysFromTerms(terms) {
    if (typeof terms !== 'string') return null;
    const text = terms.trim();
    const match = /^(\d{1,3})$/.exec(text) || /(\d{1,3})\s*(?:Kalender)?(?:tage?n?|days?)\b/i.exec(text);
    if (!match) return /\b(sofort|immediately|upon receipt)\b/i.test(text) ? 0 : null;
    const days = Number(match[1]);
    return days >= 0 && days <= PAYMENT_DAYS_MAX ? days : null;
  }

  /** The company's payment term in days: the explicit setting, else the number in its terms text, else 14. */
  function companyPaymentDays(company) {
    const explicit = normalizePaymentDays(company && company.payment_days);
    if (explicit !== null) return explicit;
    const fromTerms = paymentDaysFromTerms(company && company.payment_terms_default);
    return fromTerms !== null ? fromTerms : DEFAULT_PAYMENT_DAYS;
  }

  /** Days for one document: its own terms text first, then the company setting. */
  function documentPaymentDays(terms, company) {
    const own = paymentDaysFromTerms(terms);
    return own !== null ? own : companyPaymentDays(company);
  }

  /** The standard payment terms sentence for a number of days (stored in German, translated on print). */
  function standardPaymentTerms(days) {
    return days === 0 ? 'Sofort zahlbar ohne Abzug.' : `Zahlbar innerhalb von ${days} Tagen ohne Abzug.`;
  }

  /** True when the text is empty or one of the standard sentences, so it can be rewritten safely. */
  function isStandardPaymentTerms(text) {
    if (typeof text !== 'string') return false;
    const value = text.trim();
    return value === ''
      || /^Zahlbar innerhalb von \d{1,3} Tagen(?: ohne Abzug)?\.?$/.test(value)
      || value === 'Sofort zahlbar ohne Abzug.';
  }

  /** Local calendar date as YYYY-MM-DD (not the UTC date, which is "yesterday" just after midnight). */
  function localIsoDate(date) {
    const d = date || new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /** Adds whole days to a YYYY-MM-DD date (calendar arithmetic, no time zone shift). */
  function addIsoDays(isoDate, days) {
    const [y, m, d] = String(isoDate).slice(0, 10).split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d + days));
    return date.toISOString().slice(0, 10);
  }

  return {
    DEFAULT_ACCENT_COLOR,
    MAX_CLOSING_TEXT_LENGTH,
    PAYMENT_DAYS_MAX,
    DEFAULT_PAYMENT_DAYS,
    ACCENT_PRESETS,
    normalizeHexColor,
    contrastOnWhite,
    isReadableAccent,
    resolveAccentColor,
    hasCustomAccent,
    accentShade,
    resolveClosingText,
    normalizePaymentDays,
    paymentDaysFromTerms,
    companyPaymentDays,
    documentPaymentDays,
    standardPaymentTerms,
    isStandardPaymentTerms,
    localIsoDate,
    addIsoDays,
  };
});
