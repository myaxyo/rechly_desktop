/**
 * Search window (Strg/⌘+K): one field that finds every record, page and action.
 * The entries come from the app (RechlyPalette.setProvider): { group, title, subtitle?, keywords?,
 * icon?, hint?, run }. Ranking is ui/listTools.js. Keyboard: arrows, Enter, Escape.
 */
(function (root) {
  "use strict";

  const doc = root ? root.document : null;
  const T = (text, args) => (root && typeof root.T === "function" ? root.T(text, args) : text);
  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = (name) => (root && root.RechlyIcons ? root.RechlyIcons.icon(name) : "");
  const MAX_PER_GROUP = 6;
  const MAX_TOTAL = 40;

  let provider = () => [];
  let backdrop = null;
  let input = null;
  let list = null;
  let shown = [];
  let active = 0;
  let lastFocus = null;

  /** Entries for a query, grouped in the order the groups first appear, a few per group. */
  function results(entries, query) {
    const tools = root && root.RechlyList ? root.RechlyList : (typeof require === "function" ? require("./listTools.js") : null);
    const ranked = tools ? tools.rank(entries, query, 400) : entries;
    const empty = !String(query || "").trim();
    const perGroup = new Map();
    const out = [];
    for (const entry of ranked) {
      if (empty && entry.searchOnly) continue;
      const count = perGroup.get(entry.group) || 0;
      if (count >= MAX_PER_GROUP) continue;
      perGroup.set(entry.group, count + 1);
      out.push(entry);
      if (out.length >= MAX_TOTAL) break;
    }
    // Keep each group together, groups in the order of their best entry.
    const order = [];
    for (const entry of out) if (!order.includes(entry.group)) order.push(entry.group);
    return out.map((entry, index) => ({ entry, index })).sort((a, b) => order.indexOf(a.entry.group) - order.indexOf(b.entry.group) || a.index - b.index).map((x) => x.entry);
  }

  function build() {
    backdrop = doc.createElement("div");
    backdrop.id = "palette";
    backdrop.className = "palette-backdrop";
    backdrop.hidden = true;
    backdrop.innerHTML = `<div class="palette" role="dialog" aria-modal="true" aria-label="${esc(T("Suchen und springen"))}">
      <div class="palette-field">${icon("search")}<input type="text" id="palette-input" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="${esc(T("Rechnung, Kunde, Seite oder Aktion suchen …"))}"><kbd>Esc</kbd></div>
      <div class="palette-list" id="palette-list" role="listbox" aria-label="${esc(T("Ergebnisse"))}"></div>
      <div class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> ${esc(T("Auswählen"))}</span><span><kbd>↵</kbd> ${esc(T("Öffnen"))}</span><span><kbd>Esc</kbd> ${esc(T("Schließen"))}</span></div>
    </div>`;
    doc.body.append(backdrop);
    input = backdrop.querySelector("#palette-input");
    list = backdrop.querySelector("#palette-list");
    backdrop.addEventListener("mousedown", (event) => { if (event.target === backdrop) close(); });
    input.addEventListener("input", () => { active = 0; render(); });
    list.addEventListener("click", (event) => {
      const row = event.target.closest("[data-index]");
      if (row) choose(Number(row.dataset.index));
    });
    list.addEventListener("mousemove", (event) => {
      const row = event.target.closest("[data-index]");
      if (row && Number(row.dataset.index) !== active) { active = Number(row.dataset.index); mark(); }
    });
    backdrop.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
      else if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
      else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
      else if (event.key === "Home" && shown.length) { event.preventDefault(); active = 0; mark(true); }
      else if (event.key === "End" && shown.length) { event.preventDefault(); active = shown.length - 1; mark(true); }
      else if (event.key === "Enter") { event.preventDefault(); choose(active); }
      else if (event.key === "Tab") event.preventDefault(); // focus stays in the field
    });
  }

  function render() {
    let entries = [];
    try { entries = provider() || []; } catch { entries = []; }
    shown = results(entries, input.value);
    if (active >= shown.length) active = Math.max(0, shown.length - 1);
    if (!shown.length) {
      list.innerHTML = `<div class="palette-empty">${icon("search")}<b>${esc(T("Nichts gefunden"))}</b><span>${esc(T("Suchen Sie nach einer Nummer, einem Namen, einem Betrag oder einer Seite."))}</span></div>`;
      input.removeAttribute("aria-activedescendant");
      return;
    }
    let group = null;
    list.innerHTML = shown.map((entry, index) => {
      const head = entry.group !== group ? `<div class="palette-group" role="presentation">${esc(entry.group)}</div>` : "";
      group = entry.group;
      return `${head}<div class="palette-item" role="option" id="palette-item-${index}" data-index="${index}" aria-selected="${index === active}">
        <span class="palette-icon">${icon(entry.icon || "file")}</span>
        <span class="palette-text"><b>${esc(entry.title)}</b>${entry.subtitle ? `<small>${esc(entry.subtitle)}</small>` : ""}</span>
        ${entry.hint ? `<span class="palette-hint">${esc(entry.hint)}</span>` : ""}
      </div>`;
    }).join("");
    mark(true);
  }

  function mark(scroll) {
    list.querySelectorAll("[data-index]").forEach((row) => row.setAttribute("aria-selected", String(Number(row.dataset.index) === active)));
    const row = list.querySelector(`#palette-item-${active}`);
    if (row) {
      input.setAttribute("aria-activedescendant", row.id);
      if (scroll && typeof row.scrollIntoView === "function") row.scrollIntoView({ block: "nearest" });
    }
  }

  function move(step) {
    if (!shown.length) return;
    active = (active + step + shown.length) % shown.length;
    mark(true);
  }

  function choose(index) {
    const entry = shown[index];
    if (!entry) return;
    close(false);
    try { entry.run(); } catch (err) { if (root.console) root.console.error(err); }
  }

  function isOpen() { return Boolean(backdrop) && !backdrop.hidden; }

  function open(initial) {
    if (!doc) return;
    if (!backdrop) build();
    if (isOpen()) { input.select(); return; }
    lastFocus = doc.activeElement;
    backdrop.hidden = false;
    input.value = initial || "";
    active = 0;
    render();
    input.focus();
  }

  function close(restoreFocus) {
    if (!isOpen()) return;
    backdrop.hidden = true;
    if (restoreFocus !== false && lastFocus && lastFocus.isConnected && typeof lastFocus.focus === "function") lastFocus.focus({ preventScroll: true });
    lastFocus = null;
  }

  function toggle() { if (isOpen()) close(); else open(); }
  function setProvider(fn) { provider = typeof fn === "function" ? fn : () => []; }

  const api = { open, close, toggle, isOpen, setProvider, results };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.RechlyPalette = api;
})(typeof window !== "undefined" ? globalThis : null);
