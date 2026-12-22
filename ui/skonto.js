/*
 * Skonto (early payment discount) of an invoice: a percentage and the number
 * of days, counted from the invoice date, in which the customer may deduct it.
 * The same rules as in Rechly Web (src/lib/skonto.ts).
 *
 * The percentage applies to the amount that is due: the gross total less
 * advance payments. Credit notes and amounts of zero or less grant none.
 *
 * Pure helpers without DOM or Electron access, shared by the editor, the
 * print templates, the main-process validation, the XML export, the reports
 * and the AI draft.
 */
(function (root, factory) {
  const load = (name, file) => root[name] || (typeof require === 'function' ? require(file) : null);
  const api = factory(load('RechlyPrice', './priceMode.js'), load('RechlyDocStyle', './documentStyle.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RechlySkonto = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (price, docStyle) {
  'use strict';

  const SKONTO_DAYS_MAX = 365;
  const cents = price.centsHalfUp;

  /** What is wrong with the entered values (German source strings, translated where they are shown). */
  const SKONTO_PROBLEM_MESSAGES = {
    incomplete: 'Skonto: Bitte Prozentsatz und Tage angeben oder beide Felder leer lassen.',
    percent: 'Skonto: Der Prozentsatz muss größer als 0 und kleiner als 100 sein, mit höchstens zwei Nachkommastellen.',
    days: 'Skonto: Bitte eine ganze Zahl von 1 bis 365 Tagen angeben.',
    afterDueDate: 'Skonto: Die Skontofrist darf nicht nach dem Fälligkeitsdatum enden.',
  };

  const isBlank = (value) => value === undefined || value === null || value === '';
  const isIsoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

  function isValidSkontoPercent(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 100
      // At most two decimals: the e-invoice format has no room for more.
      && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
  }

  function isValidSkontoDays(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= SKONTO_DAYS_MAX;
  }

  /** Checks what was entered. Both fields empty means: no Skonto (`terms` is null, no problem). */
  function checkSkonto({ percent, days, issueDate, dueDate }) {
    if (isBlank(percent) && isBlank(days)) return { terms: null, problem: null };
    if (isBlank(percent) || isBlank(days)) return { terms: null, problem: 'incomplete' };
    if (!isValidSkontoPercent(percent)) return { terms: null, problem: 'percent' };
    if (!isValidSkontoDays(days)) return { terms: null, problem: 'days' };
    if (isIsoDate(issueDate) && isIsoDate(dueDate) && docStyle.addIsoDays(issueDate, days) > dueDate) {
      return { terms: null, problem: 'afterDueDate' };
    }
    return { terms: { percent, days }, problem: null };
  }

  /** Amount due: gross total less advance payments (BT-115 of the e-invoice). */
  function dueAmount(invoice) {
    const prepaid = (Array.isArray(invoice.prepayments) ? invoice.prepayments : []).reduce((sum, entry) => {
      const amount = Number(entry && entry.amount);
      return Number.isFinite(amount) && amount > 0 ? cents(sum + cents(amount)) : sum;
    }, 0);
    return cents((Number(invoice.total_gross) || 0) - prepaid);
  }

  /** The Skonto an invoice grants with its last day and amounts, or null when it grants none. */
  function invoiceSkonto(invoice) {
    if (!invoice || invoice.document_type === 'credit_note') return null;
    const percent = invoice.skonto_percent;
    const days = invoice.skonto_days;
    if (!isValidSkontoPercent(percent) || !isValidSkontoDays(days) || !isIsoDate(invoice.issue_date)) return null;
    const due = dueAmount(invoice);
    if (!(due > 0)) return null;
    const amount = cents((due * percent) / 100);
    return { percent, days, until: docStyle.addIsoDays(invoice.issue_date, days), due, amount, payable: cents(due - amount) };
  }

  /**
   * Payment terms (BT-20) of an e-invoice. XRechnung has no own field for
   * Skonto; rule BR-DE-18 prescribes one line inside the payment terms:
   *
   *     #SKONTO#TAGE=14#PROZENT=2.00#
   *
   * in capitals, the percentage with a point and two decimals, and a line break
   * after the closing #. BASISBETRAG is only for a discount that does not apply
   * to the full amount due (BT-115), so it is left out.
   */
  function eInvoicePaymentTerms(invoice, terms) {
    const text = terms || '';
    const skonto = invoiceSkonto(invoice);
    if (!skonto) return text;
    // A line typed by hand in the same notation would state the Skonto twice.
    const free = text.split(/\r?\n/).filter((line) => !/^\s*#SKONTO#/i.test(line)).join('\n').trim();
    return `${free ? `${free}\n` : ''}#SKONTO#TAGE=${skonto.days}#PROZENT=${skonto.percent.toFixed(2)}#\n`;
  }

  /** Skonto a customer deducted from a paid invoice, else 0. */
  function skontoTaken(invoice) {
    const taken = Number(invoice && invoice.skonto_taken);
    return invoice && invoice.status === 'paid' && Number.isFinite(taken) && taken > 0 ? taken : 0;
  }

  /** The stored Skonto fields of a record from a backup; anything invalid is left out. */
  function cleanSkontoFields(record, paid) {
    const result = {};
    if (!record || record.document_type === 'credit_note') return result;
    if (isValidSkontoPercent(record.skonto_percent) && isValidSkontoDays(record.skonto_days)) {
      result.skonto_percent = record.skonto_percent;
      result.skonto_days = record.skonto_days;
    }
    const taken = record.skonto_taken;
    if (paid && typeof taken === 'number' && taken > 0 && taken < Number(record.total_gross)) result.skonto_taken = cents(taken);
    return result;
  }

  /**
   * Splits a deducted Skonto over the VAT rates of the invoice, in proportion
   * to the gross amount per rate. Revenue and VAT both go down (§ 17 Abs. 1
   * UStG). The parts add up to the deducted amount to the cent.
   * Lines: { rate, net, tax, … }; further properties of a line are kept.
   */
  function splitSkonto(lines, taken) {
    const byRate = new Map();
    for (const line of lines) {
      const sum = byRate.get(line.rate) || { ...line, net: 0, tax: 0 };
      sum.net += line.net;
      sum.tax += line.tax;
      byRate.set(line.rate, sum);
    }
    const rates = [...byRate.values()]
      .map((line) => ({ line, gross: line.net + line.tax }))
      .sort((a, b) => a.gross - b.gross);
    const total = rates.reduce((sum, entry) => sum + entry.gross, 0);
    if (!(total > 0) || !(taken > 0)) return [];
    let left = taken;
    return rates.map(({ line, gross: lineGross }, index) => {
      // The largest rate comes last and takes the rounding difference.
      const gross = index === rates.length - 1 ? cents(left) : cents((taken * lineGross) / total);
      left -= gross;
      const tax = lineGross ? cents((gross * line.tax) / lineGross) : 0;
      return { ...line, net: cents(gross - tax), tax };
    });
  }

  /**
   * Reads a Skonto from the user's own words ("14 Tage 2 % Skonto, 30 Tage
   * netto"). `days` is null when the text names a percentage but no days that
   * belong to it: they are asked for, never made up. The span of the matched
   * text is returned so its days are not read as the payment term as well.
   */
  function parseSkonto(text) {
    const PERCENT = '(\\d{1,2}(?:[.,]\\d{1,2})?)\\s*(?:%|prozent)';
    // "Skonto 14 Tage 2 %"
    const daysFirst = new RegExp(`skonto\\D{0,12}?(\\d{1,3})\\s*(?:kalender)?tage?n?[^\\d\\n]{0,12}?${PERCENT}`, 'i').exec(text);
    const match = new RegExp(`(?<![\\d.,])${PERCENT}\\s*skonto`, 'i').exec(text)
      || new RegExp(`skonto\\s*(?:von|in\\s+höhe\\s+von|:)?\\s*${PERCENT}`, 'i').exec(text);
    if (!match && daysFirst) {
      const value = Number(daysFirst[2].replace(',', '.'));
      if (!isValidSkontoPercent(value)) return null;
      const span = Number(daysFirst[1]);
      return { percent: value, days: isValidSkontoDays(span) ? span : null, start: daysFirst.index, end: daysFirst.index + daysFirst[0].length };
    }
    if (!match) return null;
    const percent = Number(match[1].replace(',', '.'));
    if (!isValidSkontoPercent(percent)) return null;
    let start = match.index;
    let end = match.index + match[0].length;
    let days = null;

    // "2 % Skonto bei Zahlung innerhalb von 10 Tagen", but not "2 % Skonto 30 Tage netto"
    const after = /^([^,.;\n\d]{0,60}?)(\d{1,3})\s*(?:kalender)?tage?n?\b(\s*(?:rein\s+)?netto|\s*ohne\s+abzug)?/i.exec(text.slice(end));
    if (after && !after[3] && !/zahlbar|zahlungsziel|netto|fällig/i.test(after[1])) {
      days = Number(after[2]);
      end += after[0].length;
    } else {
      // "10 Tage 2 % Skonto", "zahlbar in 14 Tagen mit 2 % Skonto"
      const before = /(\d{1,3})\s*(?:kalender)?tage?n?\s*(?:mit|abzüglich|:|=|-|–|\/)?\s*$/i.exec(text.slice(0, start));
      if (before) {
        days = Number(before[1]);
        start = before.index;
      }
    }
    return { percent, days: isValidSkontoDays(days) ? days : null, start, end };
  }

  /**
   * Payment term and Skonto from the user's own words. The days of a Skonto
   * ("2 % Skonto innerhalb von 10 Tagen") are not the payment term, unless the
   * text names no other ("zahlbar in 14 Tagen mit 2 % Skonto").
   */
  function parsePaymentAgreement(text) {
    const skonto = parseSkonto(text);
    const findDueDays = (source) => {
      const match = source.match(/(?:zahlbar\s+in|zahlungsziel|innerhalb\s+von|fällig\s+in)\s+(\d{1,3})\s*tagen?/i)
        || source.match(/(\d{1,3})\s*tagen?\s+(?:rein\s+)?(?:netto|ohne\s+abzug|zahlungsziel)/i);
      return match ? Number.parseInt(match[1], 10) : null;
    };
    const outsideSkonto = skonto ? `${text.slice(0, skonto.start)}\n${text.slice(skonto.end)}` : text;
    return {
      dueDays: findDueDays(outsideSkonto) ?? findDueDays(text),
      skonto: skonto && { percent: skonto.percent, days: skonto.days },
    };
  }

  return {
    SKONTO_DAYS_MAX,
    SKONTO_PROBLEM_MESSAGES,
    isValidSkontoPercent,
    isValidSkontoDays,
    checkSkonto,
    dueAmount,
    invoiceSkonto,
    eInvoicePaymentTerms,
    skontoTaken,
    cleanSkontoFields,
    splitSkonto,
    parseSkonto,
    parsePaymentAgreement,
  };
});
