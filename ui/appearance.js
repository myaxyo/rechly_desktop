/**
 * Light / dark / system appearance, as in Rechly Web (dashboard header switch).
 * Loaded in <head> so the theme is set before the first paint. Screen only:
 * printed documents and PDF exports always stay light.
 */
(function () {
  "use strict";
  const KEY = "rechly.appearance";
  const MODES = ["light", "dark", "system"];
  const media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const T = (text) => (window.RechlyI18n ? window.RechlyI18n.T(text) : text);
  const ICONS = {
    light: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
    dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
    system: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
  };
  const labels = () => ({ light: T("Hell"), dark: T("Dunkel"), system: T("System") });

  function get() {
    try {
      const saved = localStorage.getItem(KEY);
      if (MODES.includes(saved)) return saved;
    } catch { /* storage unavailable: keep the default */ }
    return "light";
  }

  function isDark(mode = get()) {
    return mode === "dark" || (mode === "system" && Boolean(media && media.matches));
  }

  function renderButton() {
    const button = document.getElementById("appearance-btn");
    if (!button) return;
    const mode = get();
    button.innerHTML = ICONS[mode];
    button.setAttribute("aria-label", `${T("Darstellung")}: ${labels()[mode]}`);
    document.querySelectorAll("#appearance-menu [data-appearance]").forEach((item) => {
      item.setAttribute("aria-checked", String(item.dataset.appearance === mode));
    });
  }

  function apply() {
    const root = document.documentElement;
    root.dataset.theme = isDark() ? "dark" : "light";
    root.dataset.appearance = get();
    renderButton();
    syncNative();
  }

  /** Native menus, scroll bars and the next start follow the chosen appearance (main process). */
  let nativeMode = null;
  function syncNative() {
    const mode = get();
    if (mode === nativeMode || !window.rechly || typeof window.rechly.setAppearance !== "function") return;
    nativeMode = mode;
    Promise.resolve(window.rechly.setAppearance(mode)).catch(() => { nativeMode = null; });
  }

  function set(mode) {
    if (!MODES.includes(mode)) return;
    try { localStorage.setItem(KEY, mode); } catch { /* keep for this session only */ }
    apply();
  }

  function menu() { return document.getElementById("appearance-menu"); }

  function closeMenu(focusButton) {
    const el = menu();
    if (!el || el.hidden) return;
    el.hidden = true;
    const button = document.getElementById("appearance-btn");
    if (button) {
      button.setAttribute("aria-expanded", "false");
      if (focusButton) button.focus();
    }
  }

  function openMenu() {
    const el = menu();
    const button = document.getElementById("appearance-btn");
    if (!el || !button) return;
    el.hidden = false;
    button.setAttribute("aria-expanded", "true");
    const current = el.querySelector(`[data-appearance="${get()}"]`) || el.querySelector("[data-appearance]");
    if (current) current.focus();
  }

  function toggleMenu() {
    const el = menu();
    if (el && el.hidden) openMenu(); else closeMenu(true);
  }

  function choose(mode) {
    set(mode);
    closeMenu(true);
  }

  function onMenuKey(event) {
    const items = [...document.querySelectorAll("#appearance-menu [data-appearance]")];
    const index = items.indexOf(document.activeElement);
    if (event.key === "Escape" || event.key === "Tab") { closeMenu(event.key === "Escape"); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(index + step + items.length) % items.length].focus();
    }
  }

  if (media && typeof media.addEventListener === "function") media.addEventListener("change", apply);
  window.addEventListener("storage", (event) => { if (event.key === KEY) apply(); });
  document.addEventListener("click", (event) => {
    if (!event.target.closest || event.target.closest("#appearance-menu, #appearance-btn")) return;
    closeMenu(false);
  });
  document.addEventListener("DOMContentLoaded", () => {
    const el = menu();
    if (el) {
      el.addEventListener("keydown", onMenuKey);
      el.querySelectorAll("[data-appearance]").forEach((item) => {
        item.addEventListener("click", () => choose(item.dataset.appearance));
      });
    }
    apply();
  });
  apply();

  window.RechlyAppearance = { get, set, isDark, apply, toggleMenu, closeMenu };
})();
