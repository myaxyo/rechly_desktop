# Rechly Desktop 1.11.0 — § 13b, Versand per E-Mail, Lieferscheinnummer und Schriftgröße

Diese Version setzt Wünsche aus Ihren Rückmeldungen um.

## Steuerschuldnerschaft nach § 13b UStG (Reverse Charge)

Im Rechnungseditor gibt es den Schalter **§ 13b UStG (Reverse Charge)**, zum Beispiel für Bauleistungen an Bauunternehmer oder Leistungen an Unternehmen in der EU. Alle Positionen werden dann mit 0 % MwSt. berechnet, und die Rechnung enthält den Pflichthinweis nach § 13b UStG (auch auf englischen Dokumenten).

- XRechnung und ZUGFeRD kennzeichnen die Rechnung entsprechend. Dafür braucht der Kunde eine USt-IdNr., Rechly weist darauf hin, wenn sie fehlt.
- DATEV-Export und Steuerauswertung führen diese Umsätze getrennt (UStVA Kennzahl 60).

## Rechnung per E-Mail senden

Mit **Per E-Mail senden** speichert Rechly die Rechnung als PDF, öffnet den Ordner und legt in Ihrem E-Mail-Programm eine neue Nachricht an den Kunden an. Die PDF-Datei hängen Sie dort selbst an. Rechly verschickt keine E-Mails selbst.

## Neue Angaben auf Dokumenten

- **Geschäftsführer:** Unter Einstellungen → Unternehmen können Sie den Geschäftsführer eintragen (für GmbH und UG vorgeschrieben). Er steht in der Fußzeile aller Dokumente.
- **Lieferscheinnummer:** Rechnungen haben ein optionales Feld für die Lieferscheinnummer. Sie wird gedruckt und in der E-Rechnung übergeben.

## Rechnungsdesign: Schriftgröße und Absenderzeile

- **Schriftgröße im Dokument:** Kompakt, Normal oder Groß. Verändert Firmenname, Positionen und Summen, Adressfeld und Fußzeile bleiben an ihrem Platz.
- **Absenderzeile über der Empfängeradresse:** Die kleine Zeile mit Ihrer Anschrift ist für Fensterumschläge gedacht und lässt sich jetzt ausblenden.

Mit den Standardeinstellungen sehen Ihre Dokumente genauso aus wie bisher.

## Datenordner öffnen

Unter Einstellungen → Sprache & Daten öffnet **Ordner öffnen** direkt den Ordner, in dem Rechly Ihre Daten speichert. Unter Windows liegt er im Ordner AppData, der normalerweise ausgeblendet ist.

Alle neuen Angaben sind optional und bleiben in Sicherungen erhalten.

Rechly Desktop ist Open Source (AGPL-3.0). Ihre Rechnungsdaten werden lokal auf Ihrem Gerät gespeichert.
