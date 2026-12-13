document.addEventListener("DOMContentLoaded", async () => {
  const info = await window.rechly.getStorageInfo();
  document.getElementById("recovery-message").textContent = info.error || "";
  document.getElementById("recovery-path").textContent = info.databasePath;
  document.getElementById("recover-restart").onclick = () =>
    window.rechly.relaunchAfterRecovery();
  document.getElementById("recover-backup").onclick = async () => {
    const restored = await StorageUI.importBackup();
    if (restored) {
      document.getElementById("recovery-message").textContent =
        T("Daten wiederhergestellt. Starten Sie die App jetzt neu.");
      document.getElementById("recover-backup").disabled = true;
    }
  };
  // Escape hatch: other companies stay reachable when this one fails to open.
  try {
    const state = await window.rechly.listCompanies();
    const others = state.profiles.filter((p) => p.id !== state.activeProfileId);
    if (!state.disabled && others.length) {
      const box = document.getElementById("recovery-companies");
      const list = document.getElementById("recovery-company-list");
      for (const profile of others) {
        const button = document.createElement("button");
        button.className = "btn btn-secondary";
        button.textContent = T('Firma „{0}“ öffnen', [profile.name]);
        button.onclick = async () => {
          button.disabled = true;
          try {
            const result = await window.rechly.switchCompany(profile.id, true);
            if (result.success)
              document.getElementById("recovery-message").textContent =
                T("Firma wird geöffnet …");
            else {
              document.getElementById("recovery-message").textContent =
                result.reason || T("Die Firma konnte nicht geöffnet werden.");
              button.disabled = false;
            }
          } catch (error) {
            document.getElementById("recovery-message").textContent =
              error.message;
            button.disabled = false;
          }
        };
        list.append(button);
      }
      box.style.display = "";
    }
  } catch {
    /* Ohne Firmenliste bleiben Sicherung und Neustart verfügbar. */
  }
});
