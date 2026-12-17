/*
 * Rechly Desktop price modes (renderer + main process).
 *
 * Invoices and offers can be entered with net prices (default) or with gross
 * prices including VAT, as in Rechly Web. Stored item prices stay NET in both
 * modes; in gross mode the gross unit price is rebuilt from the stored net
 * price and the gross line totals are authoritative:
 *
 *   unit gross  = round4(net price × (1 + rate))
 *   line gross  = cents(quantity × unit gross × (1 − discount))   (half up)
 *   line net    = cents(line gross ÷ (1 + rate))                  (half up)
 *   VAT (rate)  = Σ line gross − Σ line net
 *
 * So the gross total is exactly what the user typed, and the e-invoice keeps
 * net amounts per line (EN 16931 allows the VAT per rate to differ from
 * round(basis × rate) by less than one unit, BR-CO-17).
 *
 * Net mode is unchanged: line net = cents(quantity × price × (1 − discount)),
 * VAT per rate = cents(Σ line net × rate).
 *
 * Pure helpers without DOM or Electron access, shared by the editor, the
 * print templates, the main-process validation, the XML export and the tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RechlyPrice = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PRICE_MODES = ['net', 'gross'];

  function cents(value) {
    const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
    return rounded === 0 ? 0 : rounded;
  }

  /**
   * Commercial rounding to cents for gross-entry lines: 1.25 × 2726.22 = 3407.775
   * becomes 3407.78 even though the float product is 3407.7749999…
   */
  function centsHalfUp(value) {
    if (!Number.isFinite(value)) return 0;
    const sign = value < 0 ? -1 : 1;
    const rounded = sign * Math.round(Number((Math.abs(value) * 100).toPrecision(12))) / 100;
    return rounded === 0 ? 0 : rounded;
  }

  function round4(value) {
    const rounded = Math.round((value + (value >= 0 ? Number.EPSILON : -Number.EPSILON)) * 10000) / 10000;
    return rounded === 0 ? 0 : rounded;
  }

  /** 'gross' or 'net' (anything else, including missing, is net). */
  function normalizePriceMode(value) {
    return value === 'gross' ? 'gross' : 'net';
  }

  function finite(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function factorFor(rate) {
    return 1 + finite(rate, 0) / 100;
  }

  /** Gross unit price shown and calculated with in gross mode (4 decimals). */
  function grossUnitPrice(netPrice, rate) {
    return round4(finite(netPrice, 0) * factorFor(rate));
  }

  /** Net price stored for a gross unit price (not rounded, so the gross price comes back exactly). */
  function netUnitPriceFromGross(grossPrice, rate) {
    const net = finite(grossPrice, 0) / factorFor(rate);
    return net === 0 ? 0 : net;
  }

  /** Unit price as the user sees and types it in the given mode. */
  function displayUnitPrice(netPrice, rate, mode) {
    return normalizePriceMode(mode) === 'gross' ? grossUnitPrice(netPrice, rate) : finite(netPrice, 0);
  }

  /**
   * Amounts of one position. Negative quantity with positive price is treated
   * like positive quantity with negative price (as the validation stores it).
   */
  function lineAmounts(item, mode) {
    let quantity = finite(item && item.quantity, 0);
    let price = finite(item && item.price, 0);
    if (quantity < 0 && price > 0) {
      quantity = -quantity;
      price = -price;
    }
    const rate = finite(item && item.tax_rate_percent, 0);
    const discount = finite(item && item.discount_percent, 0);
    const keep = 1 - discount / 100;
    if (normalizePriceMode(mode) === 'gross') {
      const unitGross = grossUnitPrice(price, rate);
      const gross = centsHalfUp(quantity * unitGross * keep);
      const net = centsHalfUp(gross / factorFor(rate));
      return { quantity, rate, unitNet: price, unitGross, net, gross };
    }
    const net = cents(quantity * price * keep);
    return { quantity, rate, unitNet: price, unitGross: grossUnitPrice(price, rate), net, gross: null };
  }

  /**
   * Totals per VAT rate (first-seen order, like the stored totals were always
   * summed) plus document totals.
   */
  function documentTotals(items, mode) {
    const isGross = normalizePriceMode(mode) === 'gross';
    const groups = new Map();
    for (const item of items || []) {
      const line = lineAmounts(item, mode);
      const group = groups.get(line.rate) || { rate: line.rate, net: 0, gross: 0 };
      group.net = cents(group.net + line.net);
      if (isGross) group.gross = cents(group.gross + line.gross);
      groups.set(line.rate, group);
    }
    let subtotal = 0;
    let totalVat = 0;
    let totalGross = 0;
    const list = [];
    for (const group of groups.values()) {
      const vat = isGross ? cents(group.gross - group.net) : cents((group.net * group.rate) / 100);
      const gross = isGross ? group.gross : cents(group.net + vat);
      list.push({ rate: group.rate, net: group.net, vat, gross });
      subtotal = cents(subtotal + group.net);
      totalVat = cents(totalVat + vat);
      totalGross = cents(totalGross + gross);
    }
    // Net mode keeps the historic rule: gross = net + VAT.
    if (!isGross) totalGross = cents(subtotal + totalVat);
    return { groups: list, subtotal, total_vat: totalVat, total_gross: totalGross };
  }

  return {
    PRICE_MODES,
    cents,
    centsHalfUp,
    round4,
    normalizePriceMode,
    grossUnitPrice,
    netUnitPriceFromGross,
    displayUnitPrice,
    lineAmounts,
    documentTotals,
  };
});
