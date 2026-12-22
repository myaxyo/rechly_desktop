/*
 * Why invoice lines carry 0 % VAT (renderer + main process).
 *
 * EN 16931 has a different VAT category for each of these cases (BT-118,
 * BT-151), so the rate alone is not enough for the e-invoice. The reason is
 * stored as `e_invoice.zero_vat`, in the same shape as in Rechly Web. The
 * § 13b UStG switch of the editor stays the separate `reverse_charge` flag;
 * the reason "reverse_charge" only comes from imported data.
 *
 * Kleinunternehmer (§ 19 UStG) need no reason: that follows from the company
 * settings. Invoices without a stored reason keep category Z.
 *
 * Pure helpers without DOM or Electron access, shared by the editor, the
 * print templates, the main-process validation, the XML export and the tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RechlyZeroVat = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** Texts are German keys for T()/DT(). reasonText = BT-120, reasonCode = BT-121. */
  const REASONS = {
    reverse_charge: {
      code: 'AE',
      reasonText: 'Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG)',
      reasonCode: 'VATEX-EU-AE',
      notice: 'Steuerschuldnerschaft des Leistungsempfängers gemäß § 13b UStG.',
      label: 'Kunde schuldet die Steuer (Reverse Charge)',
      help: 'Zum Beispiel Dienstleistungen an Unternehmen im EU-Ausland oder Bauleistungen an Bauunternehmen in Deutschland (§ 13b UStG). Braucht die USt-IdNr. des Kunden.',
    },
    intra_eu_supply: {
      code: 'K',
      reasonText: 'Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1 Buchst. b UStG)',
      reasonCode: 'VATEX-EU-IC',
      notice: 'Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1 Buchst. b UStG).',
      label: 'Warenlieferung an ein Unternehmen im EU-Ausland',
      help: 'Innergemeinschaftliche Lieferung (§ 4 Nr. 1 Buchst. b UStG). Braucht Ihre USt-IdNr. und die des Kunden.',
    },
    export: {
      code: 'G',
      reasonText: 'Steuerfreie Ausfuhrlieferung (§ 4 Nr. 1 Buchst. a UStG)',
      reasonCode: 'VATEX-EU-G',
      notice: 'Steuerfreie Ausfuhrlieferung (§ 4 Nr. 1 Buchst. a UStG).',
      label: 'Warenlieferung in ein Land außerhalb der EU',
      help: 'Ausfuhrlieferung (§ 4 Nr. 1 Buchst. a UStG). Braucht Ihre USt-IdNr.',
    },
    outside_scope: {
      code: 'O',
      reasonText: 'Nicht im Inland steuerbare Leistung',
      reasonCode: 'VATEX-EU-O',
      notice: 'Nicht im Inland steuerbare Leistung.',
      label: 'Dienstleistung, in Deutschland nicht steuerbar',
      help: 'Zum Beispiel Dienstleistungen an Unternehmen in der Schweiz. Braucht Ihre Steuernummer; Positionen mit Umsatzsteuer gehören auf eine eigene Rechnung.',
    },
    zero_rated: {
      // BR-Z-10: this category must not have a reason in the XML.
      code: 'Z',
      notice: 'Umsatzsteuersatz 0 % (§ 12 Abs. 3 UStG).',
      label: 'Nullsteuersatz für Photovoltaik',
      help: 'Lieferung und Montage bestimmter Photovoltaikanlagen (§ 12 Abs. 3 UStG).',
    },
    exempt: {
      code: 'E',
      reasonText: 'Steuerbefreite Leistung',
      notice: 'Steuerbefreite Leistung.',
      label: 'Andere Steuerbefreiung',
      help: 'Zum Beispiel Unterricht oder Heilbehandlungen (§ 4 UStG).',
    },
  };

  const ZERO_VAT_REASONS = Object.keys(REASONS);
  /** Offered in the editor; § 13b UStG has its own switch there. */
  const EDITOR_REASONS = ZERO_VAT_REASONS.filter((reason) => reason !== 'reverse_charge');
  const MAX_NOTE_LENGTH = 200;

  function isZeroVatReason(value) {
    return typeof value === 'string' && Object.hasOwn(REASONS, value);
  }

  function reasonInfo(reason) {
    return isZeroVatReason(reason) ? REASONS[reason] : null;
  }

  function hasZeroVatLine(items) {
    return (items || []).some((item) => (Number(item && item.tax_rate_percent) || 0) === 0);
  }

  /** The reason that applies to this document, or null when none is needed or stored. */
  function effectiveZeroVat(invoice, company) {
    const zeroVat = invoice && invoice.e_invoice && invoice.e_invoice.zero_vat;
    if (!zeroVat || !isZeroVatReason(zeroVat.reason)) return null;
    if ((company && company.is_small_business) || invoice.reverse_charge === true) return null;
    return hasZeroVatLine(invoice.items) ? zeroVat : null;
  }

  /** EN 16931 category of a 0 % line with this reason. */
  function zeroVatCategory(zeroVat) {
    const info = zeroVat ? reasonInfo(zeroVat.reason) : null;
    if (!info) return { code: 'Z' };
    const note = zeroVat.reason === 'exempt' ? String(zeroVat.note || '').trim() : '';
    return {
      code: info.code,
      ...(info.reasonText ? { reasonText: note || info.reasonText } : {}),
      ...(info.reasonCode ? { reasonCode: info.reasonCode } : {}),
    };
  }

  /**
   * Note printed on the document: { text } typed by the user, { key } for DT(),
   * or null for documents without a stored reason, which stay as they were.
   */
  function zeroVatNotice(zeroVat) {
    const info = zeroVat ? reasonInfo(zeroVat.reason) : null;
    if (!info) return null;
    const note = zeroVat.reason === 'exempt' ? String(zeroVat.note || '').trim() : '';
    return note ? { text: note } : { key: info.notice };
  }

  /** § 14a Abs. 1, 3 and 5 UStG: these invoices show the customer's VAT ID. */
  function needsBuyerVatId(zeroVat) {
    return Boolean(zeroVat) && (zeroVat.reason === 'reverse_charge' || zeroVat.reason === 'intra_eu_supply');
  }

  return {
    REASONS,
    ZERO_VAT_REASONS,
    EDITOR_REASONS,
    MAX_NOTE_LENGTH,
    isZeroVatReason,
    reasonInfo,
    hasZeroVatLine,
    effectiveZeroVat,
    zeroVatCategory,
    zeroVatNotice,
    needsBuyerVatId,
  };
});
