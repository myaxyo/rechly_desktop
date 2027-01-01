# Rechly Desktop 1.15.0 — Skonto, Kundennummern und Kopien auf ein zweites Laufwerk

Diese Version setzt mehrere Wünsche aus Ihren Rückmeldungen um: Skonto als eigenes Feld, Kundennummern, das Zahlungsdatum für jede bezahlte Rechnung, Registergericht und Registernummer in der Fußzeile und automatische Kopien in einen zweiten Ordner. Ihre gespeicherten Daten bleiben erhalten.

## Skonto

- Prozentsatz und Tage tragen Sie direkt in der Rechnung ein. Rechly druckt den passenden Satz mit Datum, Abzug und Zahlbetrag und schreibt das Skonto in die E-Rechnung.
- Beim Markieren als bezahlt wählen Sie, ob der volle oder der verminderte Betrag angekommen ist. Übersicht und Berichte rechnen mit dem Betrag, der angekommen ist.

## Zahlungsdatum

- „Als bezahlt“ fragt jetzt bei jeder Rechnung nach dem Tag des Zahlungseingangs. Heute ist vorausgewählt, Enter bestätigt.
- Mit „Zahlungsdatum ändern“ im Menü der Rechnung korrigieren Sie den Tag später.

## Kundennummern

- Kunden können eine Kundennummer haben. Sie ist durchsuchbar und steht auf Rechnungen, Angeboten und Mahnungen und in der E-Rechnung.
- In den Einstellungen legen Sie auf Wunsch ein Format für automatische Nummern fest. Bestehende Kunden erhalten Nummern erst, wenn Sie auf „Kunden ohne Nummer nummerieren“ klicken.

## Registergericht und Registernummer

Zwei freiwillige Felder in den Firmendaten. Sie stehen in der Fußzeile aller Vorlagen und in der E-Rechnung.

## Kopien in einen zweiten Ordner

- Rechly kann jede automatische Sicherungskopie zusätzlich in einen Ordner Ihrer Wahl legen, zum Beispiel auf ein anderes Laufwerk. Ist er nicht erreichbar, arbeiten Sie normal weiter und Rechly holt die Kopien später nach.
- In den Einstellungen sehen Sie, wann zuletzt kopiert wurde. Diese Kopien sind nicht verschlüsselt.

## Rechnungen mit 0 % Umsatzsteuer

Bei Positionen mit 0 % fragt Rechly nach dem Grund, zum Beispiel Lieferung in ein anderes EU-Land, Ausfuhr oder Photovoltaik. Der Hinweis steht auf der Rechnung, und die E-Rechnung enthält die passende Kategorie.

## Import

- CSV: Jede Position behält ihr Leistungsdatum oder ihren Zeitraum. Die Rechnung umfasst alle Positionen.
- CSV: Ein Leistungsdatum, das nicht lesbar ist, wird mit seiner Zeile gemeldet, und diese Rechnung wird nicht importiert. Bisher galt dann ohne Hinweis das Rechnungsdatum.
- Eigene E-Rechnungen behalten beim Import ihr Leistungsdatum oder ihren Zeitraum.

## Behoben

- Ein Datum wie 2026/10/05 wurde beim Import als der Tag davor gelesen.
- Ein Datum wie 05/10/2026 wird jetzt als 5. Oktober gelesen, nicht mehr als 10. Mai. Wenn Sie Dateien mit solchen Daten importiert haben, prüfen Sie diese Einträge bitte.
- Nach dem Wiederherstellen einer JSON-Sicherung zählten bezahlte Rechnungen zum Rechnungsdatum. Das Zahlungsdatum ist jetzt Teil der Sicherung.
- Der KI-Entwurf trägt keine Skontotage mehr ein, die Sie nicht genannt haben.

Rechly Desktop ist Open Source (AGPL-3.0). Ihre Rechnungsdaten werden lokal auf Ihrem Gerät gespeichert.
