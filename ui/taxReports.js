/*
 * Rechly Desktop tax figures: Kleinunternehmer monitor (§ 19 UStG), UStVA
 * and a simplified EÜR, as in Rechly Web (src/lib/kleinunternehmer.ts,
 * src/lib/taxReports.ts). Pure helpers without DOM access, shared by the
 * renderer and the unit tests.
 *
 * Figures are meant for transfer into ELSTER or a review with the tax
 * adviser; Rechly submits nothing. General information only, keine
 * Steuerberatung. The screens say which basis each figure uses.
 *
 * § 19 Abs. 1 Satz 1 UStG (since 1 January 2025): tax-free while the
 * Gesamtumsatz of the previous calendar year did not exceed 25.000 € and
 * that of the current year does not exceed 100.000 € (both net; exactly
 * the limit is still within it). The turnover that crosses 100.000 € is
 * already taxable.
 */
(function (root, factory) {
  const load = (name, file) => root[name] || (typeof require === 'function' ? require(file) : null);
  const api = factory(load('RechlyPrice', './priceMode.js'), load('RechlySkonto', './skonto.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RechlyTax = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (price, skonto) {
  'use strict';

  const SMALL_BUSINESS_PRIOR_YEAR_LIMIT = 25000;
  const SMALL_BUSINESS_CURRENT_YEAR_LIMIT = 100000;
  const SMALL_BUSINESS_WARN_LEVELS = [0.8, 0.9];

  function cents(value) {
    const rounded = Math.round((Number(value) + Number.EPSILON) * 100) / 100;
    return rounded === 0 || !Number.isFinite(rounded) ? 0 : rounded;
  }

  const finite = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

  /** Issued = sent or paid (legacy "open" counts as sent). Drafts never count. */
  function isIssued(invoice) {
    const status = String(invoice && invoice.status || 'draft');
    return status === 'sent' || status === 'paid' || status === 'open';
  }

  function isCreditNote(invoice) {
    return Boolean(invoice) && invoice.document_type === 'credit_note';
  }

  /** Net amount of an invoice, negative for credit notes. */
  function signedNet(invoice) {
    const net = finite(invoice && invoice.subtotal);
    return isCreditNote(invoice) ? -Math.abs(net) : net;
  }

  // ─── § 19 UStG monitor ────────────────────────────────────────────────

  /** "exceeded" only above the limit; reaching it exactly is still allowed. */
  function limitStatus(amount, limit) {
    const safe = finite(amount);
    const ratio = limit > 0 ? safe / limit : 0;
    let level = 'ok';
    if (safe > limit) level = 'exceeded';
    else if (ratio >= SMALL_BUSINESS_WARN_LEVELS[1]) level = 'warn90';
    else if (ratio >= SMALL_BUSINESS_WARN_LEVELS[0]) level = 'warn80';
    return { amount: cents(safe), limit, ratio, remaining: cents(Math.max(0, limit - safe)), level };
  }

  /** Day of the year (1–366) and days in that year for an ISO date. */
  function yearProgress(today) {
    const year = Number(String(today).slice(0, 4));
    const start = Date.UTC(year, 0, 1);
    const day = Math.floor((Date.parse(`${String(today).slice(0, 10)}T00:00:00Z`) - start) / 86400000) + 1;
    const days = Math.round((Date.UTC(year + 1, 0, 1) - start) / 86400000);
    return { day: Math.min(Math.max(day || 1, 1), days), days };
  }

  /**
   * Net turnover per calendar year from issued invoices and credit notes, by
   * invoice date (like the web app). `excludeId` leaves one invoice out.
   */
  function turnoverByYear(invoices, year, excludeId) {
    let prior = 0;
    let current = 0;
    for (const invoice of invoices || []) {
      if (!invoice || invoice.id === excludeId || !isIssued(invoice)) continue;
      const invoiceYear = Number(String(invoice.issue_date || '').slice(0, 4));
      if (invoiceYear === year) current += signedNet(invoice);
      else if (invoiceYear === year - 1) prior += signedNet(invoice);
    }
    return { prior: cents(prior), current: cents(current) };
  }

  /** Both limits plus a linear year-end projection of the current year. */
  function evaluateSmallBusiness(priorYearNet, currentYearNet, today) {
    const priorYear = limitStatus(priorYearNet, SMALL_BUSINESS_PRIOR_YEAR_LIMIT);
    const currentYear = limitStatus(currentYearNet, SMALL_BUSINESS_CURRENT_YEAR_LIMIT);
    const { day, days } = yearProgress(today);
    const yearEnd = cents((currentYear.amount / day) * days);
    return {
      year: Number(String(today).slice(0, 4)),
      priorYear,
      currentYear,
      projection: { yearEnd, exceeds: yearEnd > SMALL_BUSINESS_CURRENT_YEAR_LIMIT },
      eligible: priorYear.level !== 'exceeded' && currentYear.level !== 'exceeded',
    };
  }

  /** Monitor for the year of `today` from the stored invoices. */
  function smallBusinessMonitor(invoices, today) {
    const year = Number(String(today).slice(0, 4));
    const sums = turnoverByYear(invoices, year);
    return evaluateSmallBusiness(sums.prior, sums.current, today);
  }

  /**
   * Would issuing this invoice take the turnover of its year above 100.000 €?
   * The invoice itself is left out of the "before" sum. Credit notes never cross.
   */
  function checkCrossing(invoice, invoices) {
    const year = Number(String(invoice && invoice.issue_date || '').slice(0, 4));
    const before = turnoverByYear(invoices, year, invoice && invoice.id).current;
    const after = cents(before + signedNet(invoice));
    const alreadyExceeded = before > SMALL_BUSINESS_CURRENT_YEAR_LIMIT;
    return {
      year,
      before,
      after,
      alreadyExceeded,
      crosses: !alreadyExceeded && !isCreditNote(invoice) && after > SMALL_BUSINESS_CURRENT_YEAR_LIMIT,
    };
  }

  // ─── UStVA / EÜR ──────────────────────────────────────────────────────

  /** Inclusive period (YYYY-MM-DD) of a month 1–12, a quarter "Q1"–"Q4" or "year". */
  function periodFor(year, part) {
    const pad = (n) => String(n).padStart(2, '0');
    const lastDay = (month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (part === 'year') return { from: `${year}-01-01`, to: `${year}-12-31` };
    if (typeof part === 'string' && /^Q[1-4]$/.test(part)) {
      const start = (Number(part[1]) - 1) * 3 + 1;
      return { from: `${year}-${pad(start)}-01`, to: `${year}-${pad(start + 2)}-${pad(lastDay(start + 2))}` };
    }
    const month = Math.min(12, Math.max(1, Number(part) || 1));
    return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(lastDay(month))}` };
  }

  const inPeriod = (date, period) => Boolean(date) && date >= period.from && date <= period.to;

  /** Date a payment came in: the stored payment date, else (older invoices) the invoice date. */
  function paymentDate(invoice) {
    return String(invoice.paid_at || invoice.issue_date || '').slice(0, 10);
  }

  /**
   * Net and VAT per rate of one invoice (negative for credit notes), computed
   * like the stored totals; with one rate the stored totals are used as they are.
   */
  function invoiceRateLines(invoice, company) {
    const sign = isCreditNote(invoice) ? -1 : 1;
    if (company && company.is_small_business) {
      return [{ rate: 0, net: sign * Math.abs(finite(invoice.subtotal)), tax: 0 }];
    }
    // § 13b UStG: the recipient owes the VAT; the net amount goes to Kz. 60, no tax of our own.
    if (invoice.reverse_charge === true) {
      return [{ rate: 0, net: sign * Math.abs(finite(invoice.subtotal)), tax: 0, reverseCharge: true }];
    }
    const mode = price ? price.normalizePriceMode(invoice.price_mode) : 'net';
    const groups = price ? price.documentTotals(invoice.items || [], mode).groups : [];
    if (groups.length <= 1) {
      const rate = groups.length ? groups[0].rate : 0;
      return [{ rate, net: sign * Math.abs(finite(invoice.subtotal)), tax: sign * Math.abs(finite(invoice.total_vat)) }];
    }
    return groups.map((g) => ({ rate: g.rate, net: sign * g.net, tax: sign * g.vat }));
  }

  /**
   * A Skonto the customer deducted, as negative lines per rate. It lowers
   * revenue and VAT in the period of the payment (§ 17 Abs. 1 UStG).
   */
  function skontoRateLines(invoice, company) {
    const taken = skonto.skontoTaken(invoice);
    if (!taken) return [];
    return skonto.splitSkonto(invoiceRateLines(invoice, company), taken)
      .map((line) => ({ ...line, net: cents(-line.net), tax: cents(-line.tax) }));
  }

  /**
   * Revenue lines for the UStVA. basis "soll" (Sollversteuerung, default):
   * issued invoices by invoice date. basis "ist" (Istversteuerung, § 20 UStG):
   * paid invoices by payment date. A deducted Skonto counts at the payment date.
   */
  function revenueLines(invoices, company, basis) {
    const lines = [];
    for (const invoice of invoices || []) {
      if (!invoice || !isIssued(invoice)) continue;
      if (basis === 'ist' && invoice.status !== 'paid') continue;
      const date = basis === 'ist' ? paymentDate(invoice) : String(invoice.issue_date || '').slice(0, 10);
      for (const line of invoiceRateLines(invoice, company)) lines.push({ date, ...line });
      for (const line of skontoRateLines(invoice, company)) lines.push({ date: paymentDate(invoice), ...line });
    }
    return lines;
  }

  /** Net and input VAT of an expense (stored gross with its VAT rate). */
  function expenseAmounts(expense) {
    const gross = finite(expense && expense.amount_gross);
    const rate = finite(expense && expense.vat_rate);
    const net = cents(gross / (1 + rate / 100));
    return { gross: cents(gross), rate, net, vat: cents(gross - net) };
  }

  /** UStVA figures (Kennzahlen as in ELSTER) for a period. */
  function computeUstva(lines, expenses, period) {
    const sums = { kz81Net: 0, kz81Tax: 0, kz86Net: 0, kz86Tax: 0, kz60Net: 0, taxFreeNet: 0, flatRate24Net: 0, flatRate24Tax: 0, otherRateNet: 0, otherRateTax: 0 };
    for (const line of lines || []) {
      if (!inPeriod(line.date, period)) continue;
      if (line.reverseCharge) sums.kz60Net += line.net;
      else if (line.rate === 19) { sums.kz81Net += line.net; sums.kz81Tax += line.tax; }
      else if (line.rate === 7) { sums.kz86Net += line.net; sums.kz86Tax += line.tax; }
      else if (line.rate === 7.8 || line.rate === 5.5) { sums.flatRate24Net += line.net; sums.flatRate24Tax += line.tax; }
      else if (line.rate > 0) { sums.otherRateNet += line.net; sums.otherRateTax += line.tax; }
      else sums.taxFreeNet += line.net;
    }
    let kz66Vorsteuer = 0;
    for (const expense of expenses || []) {
      if (!inPeriod(String(expense && expense.date || '').slice(0, 10), period)) continue;
      kz66Vorsteuer += expenseAmounts(expense).vat;
    }
    const report = { period };
    for (const [key, value] of Object.entries(sums)) report[key] = cents(value);
    report.kz66Vorsteuer = cents(kz66Vorsteuer);
    // § 24 and foreign VAT are shown for information only and are not part of the Zahllast.
    report.kz83Zahllast = cents(report.kz81Tax + report.kz86Tax - report.kz66Vorsteuer);
    return report;
  }

  /**
   * Simplified EÜR (Zufluss/Abfluss): income from paid invoices by payment
   * date (older invoices without one: invoice date), expenses by their date.
   * Net amounts with the VAT listed separately, as the EÜR form asks.
   */
  function computeEuer(invoices, expenses, company, year) {
    const period = periodFor(year, 'year');
    const incomeByRate = new Map();
    let collectedVat = 0;
    for (const invoice of invoices || []) {
      if (!invoice || invoice.status !== 'paid') continue;
      if (!inPeriod(paymentDate(invoice), period)) continue;
      for (const line of [...invoiceRateLines(invoice, company), ...skontoRateLines(invoice, company)]) {
        incomeByRate.set(line.rate, (incomeByRate.get(line.rate) || 0) + line.net);
        collectedVat += line.tax;
      }
    }
    const expenseGroups = new Map();
    let paidVorsteuer = 0;
    for (const expense of expenses || []) {
      if (!inPeriod(String(expense && expense.date || '').slice(0, 10), period)) continue;
      const amounts = expenseAmounts(expense);
      const category = expense.category || 'Sonstiges';
      expenseGroups.set(category, (expenseGroups.get(category) || 0) + amounts.net);
      paidVorsteuer += amounts.vat;
    }
    const income = [...incomeByRate].map(([rate, net]) => ({ rate, net: cents(net) })).sort((a, b) => b.rate - a.rate);
    const groups = [...expenseGroups].map(([category, net]) => ({ category, net: cents(net) })).sort((a, b) => b.net - a.net);
    const totalIncome = cents(income.reduce((sum, row) => sum + row.net, 0) + collectedVat);
    const totalExpenses = cents(groups.reduce((sum, row) => sum + row.net, 0) + paidVorsteuer);
    return {
      year,
      incomeByRate: income,
      collectedVat: cents(collectedVat),
      totalIncome,
      expenseGroups: groups,
      paidVorsteuer: cents(paidVorsteuer),
      totalExpenses,
      profit: cents(totalIncome - totalExpenses),
    };
  }

  return {
    SMALL_BUSINESS_PRIOR_YEAR_LIMIT,
    SMALL_BUSINESS_CURRENT_YEAR_LIMIT,
    SMALL_BUSINESS_WARN_LEVELS,
    isIssued,
    signedNet,
    limitStatus,
    turnoverByYear,
    evaluateSmallBusiness,
    smallBusinessMonitor,
    checkCrossing,
    periodFor,
    paymentDate,
    invoiceRateLines,
    skontoRateLines,
    revenueLines,
    expenseAmounts,
    computeUstva,
    computeEuer,
  };
});
