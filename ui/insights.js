/**
 * Dashboard figures: revenue per month, largest customers and the list of open jobs.
 * Pure functions (no DOM, no storage) so they run in unit tests; ui/app.js renders the results.
 * Amounts are gross, credit notes count negative, drafts never count: the same rules as the
 * figures at the top of the dashboard.
 */
(function (root) {
  "use strict";

  const round2 = (n) => {
    const r = Math.round((Number(n) + Number.EPSILON) * 100) / 100;
    return r === 0 ? 0 : r;
  };
  const isIsoDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const isCredit = (inv) => Boolean(inv) && inv.document_type === "credit_note";
  const statusOf = (inv) => (inv && (inv.status === "sent" || inv.status === "paid") ? inv.status : "draft");
  const signedGross = (inv) => {
    const gross = Number(inv && inv.total_gross) || 0;
    return isCredit(inv) ? -Math.abs(gross) : gross;
  };
  const prepaid = (inv) =>
    round2((Array.isArray(inv && inv.prepayments) ? inv.prepayments : []).reduce((sum, p) => {
      const amount = Number(p && p.amount);
      return sum + (Number.isFinite(amount) && amount > 0 ? round2(amount) : 0);
    }, 0));
  const duePayable = (inv) => round2((Number(inv && inv.total_gross) || 0) - prepaid(inv));
  /** Money that really arrived for a paid invoice: a deducted Skonto is not part of it. */
  const received = (inv) => round2(signedGross(inv) - (statusOf(inv) === "paid" && !isCredit(inv) ? Number(inv.skonto_taken) || 0 : 0));
  const isOverdue = (inv, today) => !isCredit(inv) && statusOf(inv) === "sent" && isIsoDate(inv.due_date) && inv.due_date < today;
  const dayNumber = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
  const daysBetween = (from, to) => (isIsoDate(from) && isIsoDate(to) ? Math.round(dayNumber(to) - dayNumber(from)) : 0);

  /** "2026-12" keys for the `count` months that end with the month of `today`, oldest first. */
  function monthKeys(today, count) {
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    const keys = [];
    for (let i = count - 1; i >= 0; i -= 1) {
      const index = year * 12 + (month - 1) - i;
      keys.push(`${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`);
    }
    return keys;
  }

  /**
   * Issued invoices per month of their invoice date, split into paid and still open.
   * A credit note lowers the paid part of its month (it is money that goes back).
   */
  function monthlyRevenue(invoices, today, count) {
    const keys = monthKeys(today, count || 12);
    const byKey = new Map(keys.map((key) => [key, { key, paid: 0, open: 0, count: 0 }]));
    for (const inv of invoices || []) {
      if (statusOf(inv) === "draft" || !isIsoDate(inv.issue_date)) continue;
      const bucket = byKey.get(inv.issue_date.slice(0, 7));
      if (!bucket) continue;
      bucket.count += 1;
      if (statusOf(inv) === "paid" || isCredit(inv)) bucket.paid += received(inv);
      else bucket.open += signedGross(inv);
    }
    return keys.map((key) => {
      const b = byKey.get(key);
      const paid = round2(b.paid);
      const open = round2(b.open);
      return { key, paid, open, total: round2(paid + open), count: b.count };
    });
  }

  /** Change of the newest month against the one before, in percent; null when there is no base. */
  function monthTrend(series) {
    if (!series || series.length < 2) return null;
    const current = series[series.length - 1].total;
    const before = series[series.length - 2].total;
    if (!(before > 0)) return null;
    return Math.round(((current - before) / before) * 100);
  }

  /** Customers by issued gross amount inside the given months, largest first. */
  function topClients(invoices, clients, today, months, limit) {
    const first = `${monthKeys(today, months || 12)[0]}-01`;
    const totals = new Map();
    for (const inv of invoices || []) {
      if (statusOf(inv) === "draft" || !isIsoDate(inv.issue_date) || inv.issue_date < first || !inv.client_id) continue;
      const row = totals.get(inv.client_id) || { client_id: inv.client_id, total: 0, count: 0 };
      row.total += signedGross(inv);
      row.count += 1;
      totals.set(inv.client_id, row);
    }
    const names = new Map((clients || []).map((c) => [c.id, c.name]));
    return [...totals.values()]
      .map((row) => ({ ...row, total: round2(row.total), name: names.get(row.client_id) || "" }))
      .filter((row) => row.total > 0)
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "de"))
      .slice(0, limit || 5);
  }

  /** Issued gross and open amount per customer (customer list columns). */
  function clientTotals(invoices, today) {
    const totals = new Map();
    for (const inv of invoices || []) {
      if (statusOf(inv) === "draft" || !inv.client_id) continue;
      const row = totals.get(inv.client_id) || { total: 0, open: 0, overdue: 0, count: 0 };
      row.total = round2(row.total + signedGross(inv));
      row.count += 1;
      if (!isCredit(inv) && statusOf(inv) === "sent") {
        row.open = round2(row.open + duePayable(inv));
        if (isOverdue(inv, today)) row.overdue = round2(row.overdue + duePayable(inv));
      }
      totals.set(inv.client_id, row);
    }
    return totals;
  }

  /**
   * Open jobs in the order they matter: overdue invoices (longest first), accepted quotes that
   * are not invoiced yet, invoices due within a week, drafts, quotes that run out within a week.
   * Each entry: { kind, id, days, amount } — the texts are written where the list is rendered.
   */
  function todoList(invoices, offers, today, limit) {
    const list = [];
    const all = invoices || [];
    all.filter((inv) => isOverdue(inv, today))
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
      .forEach((inv) => list.push({ kind: "overdue", id: inv.id, days: daysBetween(inv.due_date, today), amount: duePayable(inv) }));
    (offers || []).filter((o) => o && o.status === "accepted")
      .forEach((o) => list.push({ kind: "offer-accepted", id: o.id, days: 0, amount: round2(Number(o.total_gross) || 0) }));
    all.filter((inv) => !isCredit(inv) && statusOf(inv) === "sent" && isIsoDate(inv.due_date) && inv.due_date >= today && daysBetween(today, inv.due_date) <= 7)
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
      .forEach((inv) => list.push({ kind: "due-soon", id: inv.id, days: daysBetween(today, inv.due_date), amount: duePayable(inv) }));
    all.filter((inv) => statusOf(inv) === "draft")
      .sort((a, b) => (b.created_at || 0) - (a.created_at || 0))
      .forEach((inv) => list.push({ kind: "draft", id: inv.id, days: 0, amount: round2(signedGross(inv)) }));
    (offers || []).filter((o) => o && o.status === "sent" && isIsoDate(o.valid_until) && o.valid_until >= today && daysBetween(today, o.valid_until) <= 7)
      .sort((a, b) => a.valid_until.localeCompare(b.valid_until))
      .forEach((o) => list.push({ kind: "offer-expiring", id: o.id, days: daysBetween(today, o.valid_until), amount: round2(Number(o.total_gross) || 0) }));
    return { items: list.slice(0, limit || 6), total: list.length };
  }

  /** A round axis maximum just above the largest value, and the tick values below it. */
  function niceScale(maxValue, ticks) {
    const wanted = ticks || 4;
    if (!(maxValue > 0)) return { max: 1000, step: 250, ticks: [0, 250, 500, 750, 1000] };
    const rough = maxValue / wanted;
    const power = Math.pow(10, Math.floor(Math.log10(rough)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) || 10 * power;
    const max = Math.ceil(maxValue / step) * step;
    const values = [];
    for (let v = 0; v <= max + step / 2; v += step) values.push(Math.round(v * 100) / 100);
    return { max, step, ticks: values };
  }

  /**
   * Column chart geometry for the monthly series: one stacked column per month (paid below,
   * open above, a 2px gap between them), never wider than 24px. Negative months (more credit
   * notes than invoices) are drawn as an empty column; their figure stays in the table.
   */
  function chartLayout(series, width, height) {
    const pad = { top: 12, right: 8, bottom: 26, left: 52 };
    const plotW = Math.max(10, width - pad.left - pad.right);
    const plotH = Math.max(10, height - pad.top - pad.bottom);
    const scale = niceScale(Math.max(0, ...series.map((m) => Math.max(0, m.paid) + Math.max(0, m.open))), 4);
    const band = plotW / Math.max(1, series.length);
    const barW = Math.min(24, Math.max(6, band * 0.56));
    const y = (value) => pad.top + plotH - (Math.max(0, value) / scale.max) * plotH;
    const columns = series.map((m, i) => {
      const x = pad.left + band * i + (band - barW) / 2;
      const paid = Math.max(0, m.paid);
      const open = Math.max(0, m.open);
      const paidH = (paid / scale.max) * plotH;
      const openH = (open / scale.max) * plotH;
      const gap = paidH > 0 && openH > 0 ? 2 : 0;
      return {
        key: m.key, x, width: barW, bandX: pad.left + band * i, bandWidth: band,
        paid: { y: pad.top + plotH - paidH, height: paidH },
        open: { y: pad.top + plotH - paidH - gap - Math.max(0, openH - gap), height: Math.max(0, openH - gap) },
      };
    });
    return { pad, plotW, plotH, baseline: pad.top + plotH, scale, ticks: scale.ticks.map((value) => ({ value, y: y(value) })), columns };
  }

  const api = { monthKeys, monthlyRevenue, monthTrend, topClients, clientTotals, todoList, niceScale, chartLayout, isOverdue, duePayable, signedGross };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.RechlyInsights = api;
})(typeof window !== "undefined" ? globalThis : null);
