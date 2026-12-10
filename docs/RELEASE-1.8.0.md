# Rechly Desktop 1.8.0 — Mehrere Firmen & Adressfeld im Druck korrigiert

## Neu: Mehrere Firmen in einer Installation

Rechly Desktop kann jetzt mehrere Firmen verwalten, jede mit eigenem, getrenntem Datenbestand:

- eigene Firmendaten, Steuernummern und Bankverbindung,
- getrennte Kunden- und Artikelstammdaten,
- eigene Rechnungs- und Angebotsnummernkreise,
- getrennte Rechnungen, Angebote, Ausgaben, Zeiten und Termine,
- eigene lokale Sicherungen und Einstellungen.

Ihre bisherigen Daten werden beim Update automatisch zu Ihrer ersten Firma. Dabei wird nichts verschoben oder umgeschrieben, Sie arbeiten einfach weiter.

**So wechseln Sie:** Oben in der Seitenleiste sehen Sie unter „Aktive Firma“, in welcher Firma Sie gerade arbeiten. Dort können Sie eine neue Firma anlegen, eine Firma umbenennen und zwischen Ihren Firmen wechseln. Auch der Fenstertitel zeigt die aktive Firma an, damit Sie nicht versehentlich unter der falschen Firma abrechnen.

**Sicherungen bleiben getrennt:** Export und Wiederherstellung gelten immer nur für die aktive Firma. Der Dateiname enthält den Firmennamen, zum Beispiel `Rechly_Backup_Musterfirma_GmbH_2026-12-10.rechly-backup`. Bitte erstellen Sie für jede Firma eine eigene Sicherung.

**Noch nicht enthalten:** Firmen lassen sich in dieser Version noch nicht löschen, und es gibt noch keine gemeinsame Sicherung aller Firmen.

Die bisherige Übergangslösung über Verknüpfungen mit `--user-data-dir` funktioniert weiterhin; in diesem Modus ist der Firmenwechsel in der App deaktiviert.

## Korrektur: Adressfeld im Druck

Im Layout „Klassisch“ (DIN 5008 Form B) lag das Anschriftfeld beim Drucken und im PDF-Export rund 2 mm zu tief (47 mm statt 45 mm von oben). Es sitzt jetzt wie in der Vorschau bei 45 mm.

Rechly Desktop ist kostenlos und Open Source (AGPL-3.0). Ihre Rechnungsdaten werden lokal auf Ihrem Gerät gespeichert.
