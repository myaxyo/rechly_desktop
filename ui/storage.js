window.StorageUI = (() => {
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
  let busy = false,
    finish = null;
  const message = (text, error = false) => {
    if (typeof showToast === "function")
      showToast(text, error ? "error" : "success");
    else document.getElementById("recovery-message").textContent = text;
  };
  function close(result = false) {
    if (busy) return;
    const dialog = document.getElementById("storage-dialog");
    dialog.close();
    dialog.replaceChildren();
    const resolve = finish;
    finish = null;
    resolve?.(result);
  }
  function open(title, body, submit) {
    const dialog = document.getElementById("storage-dialog");
    if (dialog.open)
      throw Error(T("Bitte schließen Sie zuerst den aktuellen Sicherungsdialog."));
    dialog.innerHTML = `<form id="storage-form"><header><span class="eyebrow">${T('DATEN & SICHERUNG')}</span><h2 id="storage-title">${esc(title)}</h2></header><div id="storage-body">${body}</div><p id="storage-error" role="alert"></p><footer><button type="button" class="btn btn-secondary" id="storage-cancel">${T('Abbrechen')}</button><button type="submit" class="btn btn-primary" id="storage-submit">${esc(submit)}</button></footer></form>`;
    dialog.querySelector("#storage-cancel").onclick = () => close();
    dialog.showModal();
    dialog.querySelector("input,button").focus();
    return new Promise((resolve) => {
      finish = resolve;
    });
  }
  async function act(action) {
    if (busy) return;
    busy = true;
    document.getElementById("storage-submit").disabled = true;
    document.getElementById("storage-error").textContent = "";
    try {
      await action();
    } catch (error) {
      document.getElementById("storage-error").textContent = error.message;
    } finally {
      busy = false;
      const button = document.getElementById("storage-submit");
      if (button) button.disabled = false;
    }
  }
  async function activeCompanyName() {
    try {
      if (window.rechly?.getActiveCompany)
        return (await window.rechly.getActiveCompany()).name || "";
    } catch {
      /* Firmen-API nicht verfügbar: generischer Text. */
    }
    return window.__activeCompanyName || "";
  }
  async function exportBackup() {
    const companyName = await activeCompanyName();
    const done = open(
      T("Verschlüsselte Sicherung erstellen"),
      `${companyName ? `<p><b>${T('Sicherung der Firma „{0}“', [esc(companyName)])}</b> ${T('– die Sicherung enthält nur die Daten dieser Firma.')}</p>` : ""}<p>${T('Diese portable Sicherung enthält Ihre Geschäftsdaten, aber keine Cloud-API-Schlüssel. Bewahren Sie eine Kopie auf einem separaten Laufwerk auf.')}</p><label>${T('Passwort (mindestens 12 Zeichen)')}<input name="password" type="password" required minlength="12" maxlength="1024" autocomplete="new-password"></label><label>${T('Passwort wiederholen')}<input name="confirmation" type="password" required minlength="12" maxlength="1024" autocomplete="new-password"></label><p class="storage-note">${T('Ohne dieses Passwort kann die Sicherung nicht wiederhergestellt werden. Speichern Sie es in Ihrem Passwortmanager.')}</p>`,
      T("Datei speichern …"),
    );
    document.getElementById("storage-form").onsubmit = (event) => {
      event.preventDefault();
      act(async () => {
        const form = event.target;
        if (form.password.value !== form.confirmation.value)
          throw Error(T("Die Passwörter stimmen nicht überein."));
        const result = await window.rechly.exportBackup(form.password.value);
        if (result.success) {
          busy = false;
          close(true);
          message(T("Verschlüsselte Sicherung gespeichert."));
        }
      });
    };
    return done;
  }
  async function importBackup() {
    let file;
    try {
      file = await window.rechly.selectBackup();
    } catch (error) {
      message(error.message, true);
      return false;
    }
    if (!file) return false;
    let phase = "preview";
    const companyName = await activeCompanyName();
    const done = open(
      T("Sicherung wiederherstellen"),
      `${companyName ? `<p>${T('Die Sicherung wird in die aktive Firma')} <b>„${esc(companyName)}“</b> ${T('wiederhergestellt. Andere Firmen bleiben unverändert.')}</p>` : ""}<p><b>${esc(file.name)}</b></p>${file.encrypted ? ('<label>' + T('Sicherungspasswort') + '<input name="password" type="password" required minlength="12" maxlength="1024" autocomplete="current-password"></label>') : ("<p>" + T('Diese ältere oder lokale Sicherung ist nicht passwortverschlüsselt. Ihre Inhalte werden vor dem Import geprüft.') + "</p>")}<p class="storage-note">${T('Zuerst prüfen Sie Firma und Datensatzanzahl. Erst im nächsten Schritt werden Ihre aktuellen Daten ersetzt.')}</p>`,
      T("Sicherung prüfen"),
    );
    document.getElementById("storage-form").onsubmit = (event) => {
      event.preventDefault();
      act(async () => {
        if (phase === "preview") {
          const preview = await window.rechly.previewBackup(
            file.token,
            event.target.password?.value || "",
          );
          const names = {
            invoices: T("Rechnungen"),
            clients: T("Kunden"),
            products: T("Leistungen & Artikel"),
            offers: T("Angebote"),
            expenses: T("Ausgaben"),
            projects: T("Projekte"),
            tasks: T("Aufgaben"),
            documents: T("Dokumente"),
            calendar: T("Termine"),
            timeEntries: T("Zeiteinträge"),
          };
          document.getElementById("storage-body").innerHTML =
            `<h3>${esc(preview.company)}</h3><dl class="storage-counts">${Object.entries(
              preview.counts,
            )
              .map(
                ([key, value]) =>
                  `<div><dt>${esc(names[key] || key)}</dt><dd>${esc(value)}</dd></div>`,
              )
              .join(
                "",
              )}</dl><p class="storage-note">${T('Die Wiederherstellung ersetzt Ihren gesamten aktuellen Datenbestand. Vorher wird eine lokale Rücksicherung angelegt. Bei einer beschädigten Datenbank bleiben die ursprünglichen Dateien erhalten.')}</p>${preview.containsApiKeys ? ("<p>" + T('Diese Altsicherung enthält API-Schlüssel. Sie werden beim Import im Schlüsselspeicher des Betriebssystems geschützt.') + "</p>") : ("<p>" + T('Cloud-API-Schlüssel sind anschließend bei Bedarf neu einzugeben.') + "</p>")}`;
          phase = "restore";
          document.getElementById("storage-submit").textContent =
            T("Daten ersetzen und wiederherstellen");
        } else {
          await window.rechly.restoreBackup(file.token);
          busy = false;
          close(true);
        }
      });
    };
    return done;
  }
  const pointInTime = (iso) => new Date(iso).toLocaleString(uiLocale(), { dateStyle: "medium", timeStyle: "short" });
  function copiesHtml(copies) {
    const state = [];
    if (copies.folder) {
      state.push(`<p class="storage-path">${esc(copies.copyFolder)}</p>`);
      if (copies.running) state.push(`<p>${T("Kopien werden gerade aktualisiert …")}</p>`);
      state.push(`<p>${copies.lastSuccess ? T("Zuletzt erfolgreich kopiert: {0}", [esc(pointInTime(copies.lastSuccess.at))]) : T("Noch keine erfolgreiche Kopie.")}</p>`);
    }
    if (copies.error) state.push(`<p class="storage-warning">${copies.errorAt && copies.folder ? T("Fehlgeschlagen am {0}:", [esc(pointInTime(copies.errorAt))]) + " " : ""}${esc(copies.error)}</p>`);
    return `<div class="storage-copies"><strong>${T("Zweiter Ordner für Rücksicherungen")}</strong><p>${T("Rechly kopiert jede lokale Rücksicherung zusätzlich in einen Ordner Ihrer Wahl, zum Beispiel auf ein Netzlaufwerk oder in einen Cloud-Ordner. Die Datenbank selbst bleibt auf diesem Computer. Die Einstellung gilt nur für die aktive Firma.")}</p><p><b>${T("Diese Kopien sind nicht verschlüsselt.")}</b> ${T("Wer den Ordner öffnen kann, kann Ihre Geschäftsdaten lesen.")}</p>${state.join("")}<div class="storage-path-row"><button type="button" class="btn btn-secondary btn-sm" data-choose-copy-folder>${copies.folder ? T("Anderen Ordner auswählen …") : T("Ordner auswählen …")}</button>${copies.folder ? `<button type="button" class="btn btn-secondary btn-sm" data-remove-copy-folder>${T("Nicht mehr kopieren")}</button>` : ""}</div></div>`;
  }
  function bindCopies(box, copies) {
    box.querySelector("[data-choose-copy-folder]").addEventListener("click", async () => {
      try {
        if (await window.rechly.chooseCopyFolder()) await renderStatus();
      } catch (error) {
        message(error.message, true);
      }
    });
    box.querySelector("[data-remove-copy-folder]")?.addEventListener("click", async () => {
      try {
        await window.rechly.removeCopyFolder();
        message(T("Rechly kopiert nicht mehr in den zweiten Ordner. Vorhandene Kopien bleiben dort."));
        await renderStatus();
      } catch (error) {
        message(error.message, true);
      }
    });
    if (copies.running) window.rechly.waitForCopies().then(renderStatus, (error) => message(error.message, true));
  }
  async function renderStatus() {
    try {
      const info = await window.rechly.getStorageInfo();
      const box = document.getElementById("storage-status");
      if (!box) return;
      const companyName = await activeCompanyName();
      box.innerHTML = `${companyName ? `<p><b>${T('Aktive Firma:')}</b> ${esc(companyName)}</p>` : ""}<strong>${T('SQLite · lokale Datenbank')}</strong><div class="storage-path-row"><p class="storage-path">${esc(info.databasePath)}</p>${window.rechly.openDataFolder ? `<button type="button" class="btn btn-secondary btn-sm" data-open-data-folder>${T('Ordner öffnen')}</button>` : ""}</div>${/appdata/i.test(String(info.databasePath || "")) ? `<p class="storage-hint">${T('Hinweis: Unter Windows ist der Ordner AppData standardmäßig ausgeblendet. Mit „Ordner öffnen“ gelangen Sie direkt hinein.')}</p>` : ""}<p>${T('Transaktionen schützen zusammengehörige Änderungen. Lokale Rücksicherungen werden an Nutzungstagen angelegt (bis zu 7 Tagessicherungen und 3 Sicherungen vor Wiederherstellungen).')}</p><p><b>${T('Geräteschutz:')}</b> ${T('Die Geschäftsdatenbank und lokalen Rücksicherungen sind nicht verschlüsselt. Nutzen Sie FileVault (Mac) bzw. BitLocker (Windows) und ein geschütztes Benutzerkonto. Cloud-API-Schlüssel werden über den sicheren Betriebssystemspeicher geschützt.')}</p><p><b>${T('Portable Sicherungen:')}</b> ${T('Exporte sind mit Ihrem Passwort verschlüsselt. Sie enthalten keine Cloud-API-Schlüssel.')}</p>${info.legacyFiles?.length ? `<p class="storage-warning">${T('Alte, unverschlüsselte JSON-Dateien wurden zur Sicherheit behalten:')} ${info.legacyFiles.map(esc).join(", ")}${T('. Entfernen Sie diese erst, nachdem Sie die übernommenen Daten und eine externe Sicherung geprüft haben.')}</p>` : ""}${info.warning ? `<p class="storage-warning">${esc(info.warning)}</p>` : ""}${info.copies ? copiesHtml(info.copies) : ""}`;
      if (info.copies) bindCopies(box, info.copies);
      box.querySelector("[data-open-data-folder]")?.addEventListener("click", () => {
        window.rechly.openDataFolder().catch((error) => message(error.message, true));
      });
    } catch (error) {
      message(error.message, true);
    }
  }
  document.addEventListener("DOMContentLoaded", () => {
    const dialog = document.createElement("dialog");
    dialog.id = "storage-dialog";
    dialog.setAttribute("aria-labelledby", "storage-title");
    dialog.oncancel = (event) => {
      event.preventDefault();
      close();
    };
    document.body.append(dialog);
    window.rechly.onBackupRequested(() => {
      if (!dialog.open)
        exportBackup().catch((error) => message(error.message, true));
    });
  });
  return { exportBackup, importBackup, renderStatus };
})();
