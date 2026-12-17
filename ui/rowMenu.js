/**
 * "Mehr" menu for table rows: a small button that opens a list of less frequent actions.
 * RechlyRowMenu.html(items, menuLabel, { buttonClass }) returns the markup; one set of document listeners
 * handles opening, closing, arrow keys, Escape and clicks outside for every menu on the page.
 * Items: { label, icon, action, danger? } — label is plain text (escaped here), action is the
 * inline handler code (the same form the rest of the renderer uses in onclick attributes).
 */
(function (root) {
  "use strict";
  const escapeText = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const iconHtml = (name) => (root && root.RechlyIcons ? root.RechlyIcons.icon(name) : "");
  let seq = 0;

  function html(items, menuLabel, opts) {
    const list = (items || []).filter(Boolean);
    if (!list.length) return "";
    const id = `row-menu-${++seq}`;
    const label = escapeText(menuLabel);
    return `<div class="row-menu">`
      + `<button type="button" class="${escapeText((opts && opts.buttonClass) || "btn btn-secondary btn-sm btn-icon")} row-menu-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="${id}" aria-label="${label}" title="${label}">${iconHtml("more")}</button>`
      + `<div class="row-menu-list" id="${id}" role="menu" aria-label="${label}" hidden>`
      + list.map((item) => `<button type="button" role="menuitem" tabindex="-1" class="row-menu-item${item.danger ? " danger" : ""}" onclick="${escapeText(item.action)}">${iconHtml(item.icon)}<span>${escapeText(item.label)}</span></button>`).join("")
      + `</div></div>`;
  }

  // ─── Behaviour (renderer only) ───
  let openMenu = null; // { button, list }

  function close(focusButton) {
    if (!openMenu) return;
    const { button, list } = openMenu;
    openMenu = null;
    list.hidden = true;
    list.classList.remove("open-up");
    list.style.left = list.style.top = "";
    button.setAttribute("aria-expanded", "false");
    if (focusButton && button.isConnected) button.focus({ preventScroll: true });
  }

  function items(list) {
    return Array.from(list.querySelectorAll('[role="menuitem"]'));
  }

  /** Fixed position next to the button, so table scroll containers never clip the menu. */
  function place(button, list) {
    const rect = button.getBoundingClientRect();
    const view = root.innerHeight || 800;
    const width = root.innerWidth || 1200;
    list.style.left = "0px";
    list.style.top = "0px";
    const height = list.offsetHeight;
    const menuWidth = list.offsetWidth;
    const up = rect.bottom + 4 + height > view - 8 && rect.top - 4 - height >= 8;
    list.classList.toggle("open-up", up);
    const top = up ? rect.top - 4 - height : Math.min(rect.bottom + 4, Math.max(8, view - 8 - height));
    const left = Math.max(8, Math.min(rect.right - menuWidth, width - 8 - menuWidth));
    list.style.top = `${Math.round(top)}px`;
    list.style.left = `${Math.round(left)}px`;
  }

  function open(button, focusIndex) {
    const list = button.parentElement && button.parentElement.querySelector(".row-menu-list");
    if (!list) return;
    close(false);
    list.hidden = false;
    button.setAttribute("aria-expanded", "true");
    openMenu = { button, list };
    place(button, list);
    const all = items(list);
    if (focusIndex !== undefined && all.length) all[(focusIndex + all.length) % all.length].focus({ preventScroll: true });
  }

  function install(doc) {
    if (!doc || typeof doc.addEventListener !== "function") return;
    doc.addEventListener("click", (event) => {
      const button = event.target.closest && event.target.closest(".row-menu-btn");
      if (button) {
        const isOpen = openMenu && openMenu.button === button;
        if (isOpen) close(false);
        else open(button, event.detail === 0 ? 0 : undefined);
        return;
      }
      if (!openMenu) return;
      // A click on an item runs its own handler first; then (and on any click outside) close.
      close(false);
    });
    doc.addEventListener("keydown", (event) => {
      const button = event.target.closest && event.target.closest(".row-menu-btn");
      if (button && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        open(button, event.key === "ArrowDown" ? 0 : -1);
        return;
      }
      if (!openMenu) return;
      const all = items(openMenu.list);
      const index = all.indexOf(doc.activeElement);
      if (event.key === "Escape") { event.preventDefault(); close(true); }
      else if (event.key === "Tab") close(false);
      else if (event.key === "ArrowDown") { event.preventDefault(); all[(index + 1) % all.length].focus({ preventScroll: true }); }
      else if (event.key === "ArrowUp") { event.preventDefault(); all[(index - 1 + all.length) % all.length].focus({ preventScroll: true }); }
      else if (event.key === "Home") { event.preventDefault(); all[0].focus({ preventScroll: true }); }
      else if (event.key === "End") { event.preventDefault(); all[all.length - 1].focus({ preventScroll: true }); }
    });
    // The menu is placed with fixed coordinates: follow the button when the page scrolls,
    // close once the button has left the window.
    doc.addEventListener("scroll", () => {
      if (!openMenu) return;
      const { button, list } = openMenu;
      const rect = button.getBoundingClientRect();
      if (!button.isConnected || rect.bottom < 0 || rect.top > (root.innerHeight || 800)) close(false);
      else place(button, list);
    }, true);
    if (root && typeof root.addEventListener === "function") root.addEventListener("resize", () => close(false));
  }

  const api = { html, close };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) {
    root.RechlyRowMenu = api;
    if (root.document) install(root.document);
  }
})(typeof window !== "undefined" ? window : globalThis);
