# Entwurf: Release-Notizen — Mehrere Firmen (noch keine Versionsnummer)

## Neu: Mehrere Firmen in einer Installation

Rechly Desktop verwaltet jetzt auf Wunsch mehrere Firmen — jede mit
vollständig getrenntem Datenbestand:

- eigene Firmendaten, Steuernummern und Bankverbindung,
- getrennte Kunden- und Artikelstammdaten,
- eigene Rechnungs- und Angebotsnummernkreise,
- getrennte Rechnungen, Angebote, Ausgaben, Zeiten und Termine,
- eigene lokale Sicherungen und Einstellungen.

Ihre bisherigen Daten werden beim Update automatisch zu Ihrer ersten Firma.
Es wird nichts verschoben und nichts verändert — Sie arbeiten einfach weiter.

**So wechseln Sie:** Oben in der Seitenleiste sehen Sie unter „Aktive Firma"
jederzeit, in welcher Firma Sie gerade arbeiten. Dort können Sie eine neue
Firma anlegen, eine Firma umbenennen und zwischen Ihren Firmen wechseln. Auch
der Fenstertitel zeigt immer die aktive Firma an, damit Sie nicht versehentlich
unter der falschen Firma abrechnen.

**Sicherungen bleiben getrennt:** Export und Wiederherstellung gelten immer nur
für die aktive Firma. Der Dateiname enthält den Firmennamen, zum Beispiel
`Rechly_Backup_Musterfirma_GmbH_2026-12-08.rechly-backup`. Bitte erstellen Sie
für jede Firma eine eigene verschlüsselte Sicherung.

Die bisherige Übergangslösung über Verknüpfungen mit `--user-data-dir`
funktioniert weiterhin wie gewohnt; in diesem Modus ist der Firmenwechsel in
der App deaktiviert.

Es gibt keine Begrenzung der Firmenanzahl. Rechly bleibt kostenlos und
vollständig offline.
