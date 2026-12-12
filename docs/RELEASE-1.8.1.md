# Rechly Desktop 1.8.1 — Korrekturen an PDF-Rechnungen

## Bezahlte Rechnungen fordern nicht mehr zur Zahlung auf

Wenn Sie eine Rechnung als „Bezahlt“ markieren, zeigt das PDF in allen drei Layouts (Klassisch, Modern, Minimal) jetzt **„Bezahlt am TT.MM.JJJJ“** statt des roten „Zahlbar bis“-Datums. Der Satz „Bitte überweisen Sie den Gesamtbetrag …“ entfällt. Das Zahlungsdatum wird ab dieser Version automatisch gespeichert, sobald eine Rechnung bezahlt ist. Bei Rechnungen, die schon vorher als bezahlt markiert waren, steht nur „Bezahlt“ ohne Datum.

## Weitere Verbesserungen

- **Deutsches Zahlenformat im PDF:** Beträge und Mengen erscheinen jetzt wie gewohnt, zum Beispiel `1.524,79 €`. XRechnung und ZUGFeRD bleiben unverändert.
- **Umsatzsteuer:** „19 %“ mit Leerzeichen. Bei nur einem Steuersatz steht der Satz einmal in der Summe („Umsatzsteuer 19 %“), bei mehreren Steuersätzen gibt es eine Zeile je Satz.
- **Artikelbeschreibung:** Die Beschreibung eines Artikels wird als zweite Zeile in die Rechnungs- oder Angebotsposition übernommen und lässt sich dort bearbeiten.
- **Fußzeile:** Telefon, Fax und Website werden angezeigt, wenn sie hinterlegt sind. Optional können Sie ein zweites Bankkonto eintragen (nur in der Fußzeile; GiroCode und E-Rechnung nutzen weiter das Hauptkonto).
- **Fußzeile in Modern und Minimal:** sitzt jetzt fest am Seitenende, auch bei mehrseitigen Rechnungen.
- **Absender:** Die Rechtsform erscheint nicht mehr doppelt, wenn sie schon im Firmennamen steht. Logo und Firmenname sind oben bündig.
- **Land beim Kunden:** Neues Auswahlfeld für das Land. Bei Empfängern außerhalb Deutschlands steht das Land in der Anschrift (alle drei Layouts) und in der E-Rechnung.
- **CSV-Import:** „Leistungszeitraum bis“ kann jetzt importiert werden, auch als Bereich oder Monat (z. B. „Oktober 2026“). Der JSON-Export behält das Enddatum.

Rechly Desktop ist kostenlos und Open Source (AGPL-3.0). Ihre Rechnungsdaten werden lokal auf Ihrem Gerät gespeichert.
