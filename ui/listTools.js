/**
 * Search and sorting for the list pages (invoices, quotes, customers, products, expenses) and
 * the ranking of the search window (ui/palette.js). Pure functions, shared with the unit tests.
 */
(function (root) {
  "use strict";

  /** Lower case, without accents and with ß as ss: "Müller" and "muller" find each other. */
  function fold(value) {
    return String(value == null ? "" : value)
      .toLocaleLowerCase("de")
      .replace(/ß/g, "ss")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  /** Every word of the search term must occur somewhere in the given texts. */
  function matches(texts, term) {
    const words = fold(term).split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const haystack = fold((Array.isArray(texts) ? texts : [texts]).filter((t) => t != null && t !== "").join(" "));
    return words.every((word) => haystack.includes(word));
  }

  const isEmpty = (value) => value == null || value === "" || (typeof value === "number" && Number.isNaN(value));

  /**
   * Sorted copy of `rows`. `accessor(row)` returns a number or a text; numbers sort as numbers,
   * texts in German order with digits as numbers (RE-2 before RE-10). Empty values always go
   * last. Rows with the same value keep their order.
   */
  function sortRows(rows, accessor, dir) {
    const sign = dir === "desc" ? -1 : 1;
    return (rows || [])
      .map((row, index) => ({ row, index, value: accessor(row) }))
      .sort((a, b) => {
        const ea = isEmpty(a.value), eb = isEmpty(b.value);
        if (ea || eb) return ea === eb ? a.index - b.index : ea ? 1 : -1;
        const result = typeof a.value === "number" && typeof b.value === "number"
          ? a.value - b.value
          : String(a.value).localeCompare(String(b.value), "de", { numeric: true, sensitivity: "base" });
        return result === 0 ? a.index - b.index : result * sign;
      })
      .map((entry) => entry.row);
  }

  /** A click on a column: the same column flips its direction, another one starts with `firstDir`. */
  function nextSort(current, key, firstDir) {
    if (current && current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
    return { key, dir: firstDir || "asc" };
  }

  /**
   * How well `text` answers `query` (0 = not at all). The start of the text beats the start of
   * a word, which beats any other place; a shorthand of one word comes last.
   */
  function score(text, query) {
    const hay = fold(text);
    const needle = fold(query).trim();
    if (!needle) return 1;
    if (!hay) return 0;
    if (hay === needle) return 100;
    if (hay.startsWith(needle)) return 80;
    const at = hay.indexOf(needle);
    if (at > 0) return /[\s\-_/.,(]/.test(hay[at - 1]) ? 60 : 40;
    // Several words: all of them must be found, in any order.
    const words = needle.split(/\s+/).filter(Boolean);
    if (words.length > 1 && words.every((word) => hay.includes(word))) return 30;
    // Shorthand inside one word, from its first letter on ("rchn" finds "Rechnung").
    if (words.length === 1 && needle.length >= 2 && needle.length <= 12) {
      for (const word of hay.split(/[^\p{L}\p{N}]+/u)) {
        if (word[0] !== needle[0]) continue;
        let i = 0;
        for (const ch of word) if (ch === needle[i]) i += 1;
        if (i === needle.length) return 10;
      }
    }
    return 0;
  }

  /**
   * The best entries for a query. An entry has a title, an optional subtitle and keywords; the
   * title counts most. With an empty query the entries come back in their own order.
   */
  function rank(entries, query, limit) {
    const list = entries || [];
    const max = limit || 50;
    if (!fold(query).trim()) return list.slice(0, max);
    return list
      .map((entry, index) => {
        const title = score(entry.title, query);
        const rest = Math.max(score(entry.subtitle, query), score(entry.keywords, query));
        return { entry, index, value: Math.max(title * 2, rest) };
      })
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value || a.index - b.index)
      .slice(0, max)
      .map((item) => item.entry);
  }

  const api = { fold, matches, sortRows, nextSort, score, rank };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.RechlyList = api;
})(typeof window !== "undefined" ? globalThis : null);
