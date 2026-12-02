# Rechly Desktop 1.6.8 — CSV-Kundenimport & Fehlerberichte

Dieses Patch-Release verbessert die Zuverlässigkeit beim CSV-Import von Kunden und macht Import-Ergebnisse transparent:

- **Einheitliche Kunden-Validierung:** Live-Vorschau und Import verwenden jetzt dieselbe Mapping- und Validierungslogik; nur Name/Firma ist Pflichtfeld, fehlende optionale Felder erhalten sichere Standardwerte (Land standardmäßig `DE`).
- **Robuste CSV-Erkennung:** Unterstützt Semikolon- und Komma-Trennzeichen, UTF-8 mit und ohne BOM, Spaltennamen wie `Name/Firma` sowie Windows- (`CRLF`), Unix- (`LF`) und klassische macOS-Zeilenumbrüche (`CR`).
- **Klare Rückmeldung bei Fehlern:** Import-Toast und Zusammenfassung zeigen jetzt importierte, übersprungene (Duplikate) und fehlgeschlagene Datensätze inklusive der ersten Fehlergründe — statt bei Komplettausfall fälschlich „Umzug abgeschlossen!“ anzuzeigen.

Die App bleibt vollständig offline; alle Daten und Importe bleiben lokal auf Ihrem Gerät.
