# Rechly Desktop 1.12.0 — Neues lokales KI-Modell

## Rechly V6: für Rechly trainiert

Die Schnellerfassung („Rechnung als Satz eintippen“) nutzt jetzt **Rechly V6** (`jonprompter/rechly-v6-2b`). Das Modell ist für genau diese Aufgabe trainiert und läuft über Ollama auf Ihrem Computer. Es steht unter der Lizenz Apache 2.0.

- **Download:** 2,0 GB, einmalig in der Einrichtung oder unter Einstellungen → KI.
- **Arbeitsspeicher:** etwa 1,7 GB. Auf Computern mit weniger als 8 GB RAM kann es langsam sein.
- **Ergebnisse:** In einem internen Test mit 203 erzeugten Aufgaben waren 185 vollständig richtig. [Alle Ergebnisse und Grenzen](https://huggingface.co/jonprompter/rechly-v6-2b).

**Das Modell kann Fehler machen.** Bitte prüfen Sie jeden Entwurf, bevor Sie ihn verwenden. Es ersetzt keine Steuerberatung.

## Wenn Sie schon ein älteres Modell nutzen

Ihre Einstellung bleibt, wie sie ist. Unter Einstellungen → KI können Sie Rechly V6 herunterladen und das alte Modell entfernen. Die älteren Modelle werden nicht mehr zum Download angeboten. Die Lizenz von Rechly-DE-3B erlaubt keine gewerbliche Nutzung.

## Verbesserungen bei der Schnellerfassung

- **Mehr Zeit für langsame Computer:** Rechly wartet jetzt bis zu 2 Minuten auf die Antwort des lokalen Modells, bisher waren es 15 Sekunden.
- **Skonto geht nicht mehr verloren:** Wenn Sie ein Skonto eintippen und das Modell es weglässt, trägt Rechly es wieder in die Zahlungsbedingungen ein.

Rechly Desktop ist Open Source (AGPL-3.0). Ihre Rechnungsdaten werden lokal auf Ihrem Gerät gespeichert.
