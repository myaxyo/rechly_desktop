// Firmen-Wechsler: jede Firma hat einen vollständig getrennten Datenordner.
// Der Wechsel lädt den Renderer neu (Main-Prozess), damit kein Zustand leckt.
window.CompaniesUI = (() => {
  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  let state = null;
  let busy = false;

  const toast = (text, error = false) => {
    if (typeof showToast === "function")
      showToast(text, error ? "error" : "success");
  };

  function ensureModal(id, title, body, footer) {
    let modal = document.getElementById(id);
    if (!modal) {
      modal = document.createElement("div");
      modal.className = "modal-backdrop";
      modal.id = id;
      document.body.append(modal);
    }
    modal.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-header"><div class="modal-title">${esc(title)}</div>
      <button class="btn btn-secondary btn-sm btn-icon" data-close aria-label="${T('Schließen')}">${window.RechlyIcons ? window.RechlyIcons.icon('x') : '×'}</button></div>
      <div class="modal-body">${body}</div>
      <div class="modal-footer">${footer}</div></div>`;
    modal.querySelector("[data-close]").onclick = () => hide(id);
    modal.addEventListener("click", (event) => {
      if (event.target === modal) hide(id);
    });
    return modal;
  }
  function show(id) {
    document.getElementById(id).style.display = "flex";
  }
  function hide(id) {
    const modal = document.getElementById(id);
    if (modal) modal.style.display = "none";
  }

  function confirmDialog(title, text, confirmLabel) {
    return new Promise((resolve) => {
      const modal = ensureModal(
        "modal-company-confirm",
        title,
        `<p>${esc(text)}</p>`,
        `<button class="btn btn-secondary" id="company-confirm-no">${T('Abbrechen')}</button>
         <button class="btn btn-primary" id="company-confirm-yes">${esc(confirmLabel)}</button>`,
      );
      const done = (value) => {
        hide("modal-company-confirm");
        resolve(value);
      };
      modal.querySelector("[data-close]").onclick = () => done(false);
      modal.querySelector("#company-confirm-no").onclick = () => done(false);
      modal.querySelector("#company-confirm-yes").onclick = () => done(true);
      show("modal-company-confirm");
    });
  }

  function hasUnsavedEdits() {
    const ownModals = new Set([
      "modal-companies",
      "modal-company-new",
      "modal-company-rename",
      "modal-company-confirm",
      "modal-company-delete",
    ]);
    for (const modal of document.querySelectorAll(".modal-backdrop"))
      if (!ownModals.has(modal.id) && modal.style.display === "flex")
        return true;
    const print = document.getElementById("print-modal");
    if (print && print.style.display === "flex") return true;
    const onboarding = document.getElementById("onboarding");
    if (onboarding && onboarding.style.display !== "none" && onboarding.style.display !== "")
      return true;
    // Invoice/offer editor is rendered into the content area.
    return Boolean(document.getElementById("save-document"));
  }

  async function confirmUnsaved() {
    if (!hasUnsavedEdits()) return true;
    return confirmDialog(
      T("Firma wechseln?"),
      T("Sie bearbeiten gerade etwas oder ein Dialog ist geöffnet. Nicht gespeicherte Eingaben gehen beim Firmenwechsel verloren. Möchten Sie trotzdem wechseln?"),
      T("Trotzdem wechseln"),
    );
  }

  function setSwitching(on) {
    let overlay = document.getElementById("company-switching");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "company-switching";
      overlay.className = "no-print";
      overlay.innerHTML = ("<div>" + T('Firma wird gewechselt …') + "</div>");
      document.body.append(overlay);
    }
    overlay.style.display = on ? "flex" : "none";
  }

  async function doSwitch(id, force = false) {
    if (busy) return;
    busy = true;
    setSwitching(true);
    try {
      const result = await window.rechly.switchCompany(id, force);
      if (result.needsConfirm) {
        setSwitching(false);
        busy = false;
        const ok = await confirmDialog(
          T("Firma wechseln?"),
          result.reason || T("Möchten Sie trotzdem wechseln?"),
          T("Trotzdem wechseln"),
        );
        if (ok) return doSwitch(id, true);
        return;
      }
      // Erfolg: Der Main-Prozess lädt den Renderer neu; Overlay bleibt stehen.
    } catch (error) {
      setSwitching(false);
      toast(error.message, true);
    } finally {
      busy = false;
    }
  }

  async function switchTo(id) {
    hide("modal-companies");
    if (!(await confirmUnsaved())) return;
    await doSwitch(id);
  }

  function openRename(profile) {
    hide("modal-companies");
    const modal = ensureModal(
      "modal-company-rename",
      T("Firma umbenennen"),
      `<div class="form-group"><label for="company-rename-name">${T('Firmenname')}</label>
       <input type="text" id="company-rename-name" maxlength="80" value="${esc(profile.name)}"></div>
       <p class="companies-note">${T('Nur die Bezeichnung in der Firmenliste und im Fenstertitel ändert sich. Die Daten der Firma bleiben unverändert.')}</p>
       <p class="companies-error" id="company-rename-error" role="alert"></p>`,
      `<button class="btn btn-secondary" id="company-rename-cancel">${T('Abbrechen')}</button>
       <button class="btn btn-primary" id="company-rename-save">${T('Umbenennen')}</button>`,
    );
    modal.querySelector("#company-rename-cancel").onclick = () =>
      hide("modal-company-rename");
    modal.querySelector("#company-rename-save").onclick = async () => {
      const name = modal.querySelector("#company-rename-name").value;
      try {
        await window.rechly.renameCompany(profile.id, name);
        hide("modal-company-rename");
        await refresh();
        toast(T("Firma umbenannt."));
      } catch (error) {
        modal.querySelector("#company-rename-error").textContent =
          error.message;
      }
    };
    show("modal-company-rename");
    modal.querySelector("#company-rename-name").focus();
    modal.querySelector("#company-rename-name").select();
  }

  function countsText(counts) {
    if (!counts) return T("Der Inhalt dieser Firma konnte nicht gelesen werden.");
    return T("Inhalt der Firma – Rechnungen: {0}, Angebote: {1}, Kunden: {2}, Ausgaben: {3}.", [
      counts.invoices,
      counts.offers,
      counts.clients,
      counts.expenses,
    ]);
  }

  async function openDelete(profile) {
    hide("modal-companies");
    let info;
    try {
      info = await window.rechly.companyDeleteInfo(profile.id);
    } catch (error) {
      toast(error.message, true);
      return;
    }
    if (!info.deletable) {
      toast(info.reason, true);
      return;
    }
    const name = info.profile.name;
    const extra = [];
    if (info.isActive)
      extra.push(
        `<p>${esc(T("Dies ist die aktive Firma. Danach wechselt Rechly zu „{0}“.", [info.fallback ? info.fallback.name : ""]))}</p>`,
      );
    if (info.runningTimer)
      extra.push(
        `<p class="companies-error">${esc(T("In dieser Firma läuft noch ein Zeittimer. Er geht mit der Firma verloren."))}</p>`,
      );
    const modal = ensureModal(
      "modal-company-delete",
      T("Firma löschen"),
      `<p><strong>${esc(name)}</strong></p>
       <p>${esc(countsText(info.counts))}</p>
       <p>${esc(T("Der gesamte Datenordner dieser Firma wird gelöscht: Rechnungen, Angebote, Kunden, Artikel, Ausgaben, Zeiten, Logo und Einstellungen. Das lässt sich nicht rückgängig machen."))}</p>
       ${extra.join("")}
       <p class="companies-note">${esc(T("Vorher legt Rechly automatisch eine Sicherungskopie in diesem Ordner an (unverschlüsselt, nur auf diesem Gerät): {0} Sie lässt sich unter „Lokale Daten & Sicherungen“ zur Wiederherstellung auswählen. Löschen Sie die Datei später selbst, wenn die Daten ganz verschwinden sollen.", [info.backupDirectory]))}</p>
       <div class="form-group"><label for="company-delete-name">${esc(T("Zur Bestätigung den Firmennamen eingeben:"))}</label>
       <input type="text" id="company-delete-name" maxlength="80" autocomplete="off" placeholder="${esc(name)}"></div>
       <p class="companies-error" id="company-delete-error" role="alert"></p>`,
      `<button class="btn btn-secondary" id="company-delete-cancel">${T('Abbrechen')}</button>
       <button class="btn btn-danger-outline" id="company-delete-confirm" disabled>${T('Firma endgültig löschen')}</button>`,
    );
    const input = modal.querySelector("#company-delete-name");
    const confirmButton = modal.querySelector("#company-delete-confirm");
    const errorBox = modal.querySelector("#company-delete-error");
    input.addEventListener("input", () => {
      confirmButton.disabled = input.value.trim() !== name;
    });
    modal.querySelector("#company-delete-cancel").onclick = () =>
      hide("modal-company-delete");
    confirmButton.onclick = async () => {
      if (busy || input.value.trim() !== name) return;
      errorBox.textContent = "";
      if (info.isActive && !(await confirmUnsaved())) return;
      busy = true;
      confirmButton.disabled = true;
      if (info.isActive) setSwitching(true);
      try {
        const result = await window.rechly.deleteCompany(profile.id, input.value);
        hide("modal-company-delete");
        if (result.switched) {
          // Der Main-Prozess lädt den Renderer neu; Overlay bleibt stehen.
          return;
        }
        await refresh();
        toast(T("Firma gelöscht. Sicherungskopie: {0}", [result.backupPath]));
        if (result.warning) toast(result.warning, true);
      } catch (error) {
        setSwitching(false);
        errorBox.textContent = error.message;
        confirmButton.disabled = input.value.trim() !== name;
      } finally {
        busy = false;
      }
    };
    show("modal-company-delete");
    input.focus();
  }

  function openNew() {
    hide("modal-companies");
    const modal = ensureModal(
      "modal-company-new",
      T("Neue Firma anlegen"),
      `<p>${T('Die neue Firma erhält einen vollständig getrennten Datenbestand: eigene Firmendaten und Steuernummern, eigene Kunden und Artikel, eigene Rechnungsnummernkreise sowie getrennte Rechnungen und Angebote.')}</p>
       <div class="form-group"><label for="company-new-name">${T('Name der Firma *')}</label>
       <input type="text" id="company-new-name" maxlength="80" placeholder="${T('z. B. Beispiel Fotografie')}"></div>
       <p class="companies-note">${T('Sie starten leer und richten die Firma danach wie bei einer Neuinstallation ein. Eine vorhandene Sicherung können Sie anschließend in der neuen Firma wiederherstellen.')}</p>
       <p class="companies-error" id="company-new-error" role="alert"></p>`,
      `<button class="btn btn-secondary" id="company-new-cancel">${T('Abbrechen')}</button>
       <button class="btn btn-primary" id="company-new-create">${T('Firma anlegen und wechseln')}</button>`,
    );
    modal.querySelector("#company-new-cancel").onclick = () =>
      hide("modal-company-new");
    modal.querySelector("#company-new-create").onclick = async () => {
      const name = modal.querySelector("#company-new-name").value;
      const errorBox = modal.querySelector("#company-new-error");
      errorBox.textContent = "";
      if (!(await confirmUnsaved())) return;
      setSwitching(true);
      try {
        const result = await window.rechly.createCompany(name, false);
        if (result.needsConfirm) {
          setSwitching(false);
          const ok = await confirmDialog(
            T("Firma wechseln?"),
            result.reason || T("Möchten Sie trotzdem wechseln?"),
            T("Trotzdem wechseln"),
          );
          if (ok && result.profile) await doSwitch(result.profile.id, true);
          else hide("modal-company-new");
        }
        // Erfolg ohne Rückfrage: der Renderer wird neu geladen.
      } catch (error) {
        setSwitching(false);
        errorBox.textContent = error.message;
      }
    };
    show("modal-company-new");
    modal.querySelector("#company-new-name").focus();
  }

  function openSwitcher() {
    if (!state) return;
    const rows = state.profiles
      .map((profile) => {
        const active = profile.id === state.activeProfileId;
        const last = profile.lastOpenedAt
          ? new Date(profile.lastOpenedAt).toLocaleDateString(uiLocale())
          : "";
        return `<div class="company-row${active ? " active" : ""}" data-company-id="${esc(profile.id)}">
          <span class="company-dot" style="background:${esc(profile.color || "#2855d9")}"></span>
          <span class="company-row-main"><strong>${esc(profile.name)}</strong>
          <small>${active ? T("● Aktiv") : T('Zuletzt geöffnet: {0}', [esc(last)])}</small></span>
          ${active ? "" : `<button class="btn btn-primary btn-sm" data-switch="${esc(profile.id)}">${T('Wechseln')}</button>`}
          <button class="btn btn-secondary btn-sm" data-rename="${esc(profile.id)}">${T('Umbenennen')}</button>
          ${profile.id === "default" ? "" : `<button class="btn btn-danger-outline btn-sm" data-delete="${esc(profile.id)}">${T('Löschen')}</button>`}
        </div>`;
      })
      .join("");
    const modal = ensureModal(
      "modal-companies",
      T("Firma wechseln"),
      `<p class="companies-note">${T('Aktive Firma:')} <strong>${esc(state.active.name)}</strong>${T('. Jede Firma besitzt einen vollständig getrennten Datenbestand.')}</p>
       <div class="company-list">${rows}</div>`,
      `<button class="btn btn-secondary" id="company-list-close">${T('Schließen')}</button>
       <button class="btn btn-primary" id="company-list-new">${T('+ Neue Firma anlegen')}</button>`,
    );
    modal.querySelector("#company-list-close").onclick = () =>
      hide("modal-companies");
    modal.querySelector("#company-list-new").onclick = openNew;
    for (const button of modal.querySelectorAll("[data-switch]"))
      button.onclick = () => switchTo(button.dataset.switch);
    for (const button of modal.querySelectorAll("[data-rename]"))
      button.onclick = () => {
        const profile = state.profiles.find((p) => p.id === button.dataset.rename);
        if (profile) openRename(profile);
      };
    for (const button of modal.querySelectorAll("[data-delete]"))
      button.onclick = () => {
        const profile = state.profiles.find((p) => p.id === button.dataset.delete);
        if (profile) openDelete(profile);
      };
    show("modal-companies");
  }

  function render() {
    const box = document.getElementById("company-switcher");
    if (!box || !state) return;
    const active = state.active;
    window.__activeCompanyName = active.name;
    document.title = T('Rechly Desktop — {0}', [active.name]);
    if (state.disabled) {
      box.innerHTML = `<div class="company-active-label">${T('Aktive Firma')}</div>
        <div class="company-active-name"><span class="company-dot" style="background:${esc(active.color || "#2855d9")}"></span>${esc(active.name)}</div>
        <p class="company-disabled-note">${T('Gestartet mit --user-data-dir – Firmenwechsel ist hier deaktiviert.')}</p>`;
      return;
    }
    box.innerHTML = `<div class="company-active-label">${T('Aktive Firma')}</div>
      <button type="button" class="company-switcher-button" id="company-switcher-button" title="${T('Firma wechseln')}">
        <span class="company-dot" style="background:${esc(active.color || "#2855d9")}"></span>
        <span class="company-switcher-name">${esc(active.name)}</span>
        <span aria-hidden="true">▾</span>
      </button>`;
    box.querySelector("#company-switcher-button").onclick = openSwitcher;
  }

  async function refresh() {
    if (!window.rechly?.listCompanies) return;
    state = await window.rechly.listCompanies();
    render();
  }

  document.addEventListener("DOMContentLoaded", () => {
    refresh().catch(() => {
      /* Ohne Firmen-API bleibt die App wie bisher bedienbar. */
    });
  });

  return {
    refresh,
    openSwitcher,
    openNew,
    get activeName() {
      return state?.active?.name || "";
    },
  };
})();
