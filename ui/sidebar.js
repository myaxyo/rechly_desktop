/**
 * Sidebar: navigation groups that fold, and the narrow icon rail (Strg/⌘+B).
 * Both choices are kept on this device (localStorage). The page that is open always stays
 * visible, also inside a folded group.
 */
(function (root) {
  "use strict";

  const doc = root ? root.document : null;
  const T = (text, args) => (root && typeof root.T === "function" ? root.T(text, args) : text);
  const icon = (name) => (root && root.RechlyIcons ? root.RechlyIcons.icon(name) : "");
  const KEY_GROUPS = "rechly.nav.folded";
  const KEY_RAIL = "rechly.sidebar.rail";

  const read = (key, fallback) => {
    try {
      const value = JSON.parse(root.localStorage.getItem(key));
      return value == null ? fallback : value;
    } catch { return fallback; }
  };
  const write = (key, value) => {
    try { root.localStorage.setItem(key, JSON.stringify(value)); } catch { /* applies until the app closes */ }
  };

  /** The nav items between this group title and the next one. */
  function itemsOf(title) {
    const items = [];
    for (let el = title.nextElementSibling; el && !el.classList.contains("nav-group-title") && !el.classList.contains("sidebar-footer"); el = el.nextElementSibling) {
      if (el.classList.contains("nav-item")) items.push(el);
    }
    return items;
  }

  function applyGroup(title, folded) {
    title.classList.toggle("folded", folded);
    title.setAttribute("aria-expanded", String(!folded));
    itemsOf(title).forEach((item) => item.classList.toggle("nav-folded", folded));
  }

  function foldedGroups() {
    const value = read(KEY_GROUPS, []);
    return Array.isArray(value) ? value.filter((n) => Number.isInteger(n)) : [];
  }

  function toggleGroup(title, index) {
    const folded = !title.classList.contains("folded");
    applyGroup(title, folded);
    const set = new Set(foldedGroups());
    if (folded) set.add(index); else set.delete(index);
    write(KEY_GROUPS, [...set]);
  }

  function isRail() { return doc.body.classList.contains("sidebar-rail"); }

  function setRail(on) {
    doc.body.classList.toggle("sidebar-rail", on);
    const button = doc.getElementById("sidebar-toggle");
    if (button) button.setAttribute("aria-pressed", String(on));
    write(KEY_RAIL, Boolean(on));
  }

  function toggleRail() { setRail(!isRail()); }

  function init() {
    const sidebar = doc.querySelector(".sidebar");
    if (!sidebar) return;
    const folded = foldedGroups();
    sidebar.querySelectorAll(".nav-group-title").forEach((title, index) => {
      title.setAttribute("role", "button");
      title.tabIndex = 0;
      title.insertAdjacentHTML("beforeend", `<span class="nav-group-chevron">${icon("chevron")}</span>`);
      title.addEventListener("click", () => toggleGroup(title, index));
      title.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleGroup(title, index); }
      });
      applyGroup(title, folded.includes(index));
    });
    // The rail shows icons only: the label becomes the tooltip.
    sidebar.querySelectorAll(".nav-item").forEach((item) => {
      const label = item.querySelector(".nav-left");
      if (label && !item.title) item.title = label.textContent.trim();
    });
    const button = doc.getElementById("sidebar-toggle");
    if (button) {
      button.innerHTML = icon("sidebar");
      const key = root.rechly && root.rechly.platform === "darwin" ? "⌘B" : T("Strg+B");
      button.title = T("Seitenleiste ein- oder ausklappen ({0})", [key]);
    }
    if (read(KEY_RAIL, false) === true) setRail(true);
  }

  if (doc && typeof doc.addEventListener === "function") doc.addEventListener("DOMContentLoaded", init);

  const api = { toggleRail, setRail, isRail };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.RechlySidebar = api;
})(typeof window !== "undefined" ? globalThis : null);
