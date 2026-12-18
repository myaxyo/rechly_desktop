# Rechly Desktop 1.10.0 — Rechnungsdesign, Mahnungen, Steuerauswertung und Dunkelmodus

Mit dieser Version bekommt Rechly Desktop die wichtigsten Neuerungen der Web-Version. Alles läuft weiterhin auf Ihrem Gerät.

## Rechnungsdesign mit Live-Vorschau

Die Einstellungen sind jetzt in Bereiche aufgeteilt: **Unternehmen**, **Rechnungsdesign**, **KI-Assistent** sowie **Sprache & Daten**. Unter **Rechnungsdesign** stellen Sie Vorlage, Logo, Akzentfarbe, Einleitungs- und Schlusstexte für Rechnungen und Angebote, das Standard-Zahlungsziel in Tagen, GiroCode und Nummernkreise ein. Eine maßstabsgetreue Vorschau zeigt jede Änderung sofort.

Unten auf Rechnungen, Gutschriften und Angeboten steht jetzt eine kleine graue Zeile „Erstellt mit Rechly · rechly.de“. Sie lässt sich unter **Rechnungsdesign → Rechly-Hinweis im PDF** abschalten.

## Entwürfe zuerst, ausgestellte Rechnungen bleiben unverändert

- Neue Rechnungen und Gutschriften beginnen als **Entwurf** und lassen sich frei bearbeiten.
- Sobald eine Rechnung als offen oder bezahlt markiert ist, bleibt ihr Inhalt unverändert. Sie kann nicht mehr zum Entwurf werden und nicht gelöscht werden. Korrekturen erstellen Sie über **Gutschrift erstellen**.
- Eine versehentlich als bezahlt markierte Rechnung kann zurück auf „Offen“.

**Gut zu wissen:** Rechnungen, die Sie bereits als offen oder bezahlt markiert haben, öffnen sich nach dem Update nur noch zum Ansehen.

## Mahnungen

Für überfällige Rechnungen gibt es jetzt Zahlungserinnerung, 1. Mahnung und 2. Mahnung als Brief nach DIN 5008, mit eigener Nummer (MA-JJJJ-NNN), optionaler Mahngebühr, Hinweistext und GiroCode für den Gesamtbetrag. Drucken oder als PDF speichern.

## Preise netto oder brutto eingeben

Über dem Positionsblock von Rechnungen und Angeboten wählen Sie **Preise: Netto | Brutto**. Im Brutto-Modus stimmt die Endsumme genau mit Ihren eingegebenen Bruttopreisen überein, Netto und Umsatzsteuer werden daraus berechnet.

## Kleinunternehmer-Grenze und Steuerauswertung

- Für Kleinunternehmer nach § 19 UStG zeigt die Übersicht den Umsatz im Vergleich zu den Grenzen (Vorjahr 25.000 €, laufendes Jahr 100.000 €) mit Warnung ab 80 und 90 %. Bevor ein Entwurf die 100.000-€-Grenze überschreiten würde, fragt Rechly nach.
- Neue Ansicht **Steuerauswertung**: Umsatzsteuer-Voranmeldung je Monat oder Quartal (Kennzahlen 81, 86, 66 und 83, Soll- oder Ist-Versteuerung) und eine vereinfachte Einnahmenüberschussrechnung je Jahr. Die Werte dienen als Hilfe beim Ausfüllen, bitte prüfen Sie sie vor der Abgabe.
- Bei Artikeln und Ausgaben stehen zusätzlich 7,8 % und 5,5 % (§ 24 UStG) sowie „Anderer Satz …“ zur Auswahl.

## DATEV-Export ohne Entwürfe

Der DATEV-Buchungsstapel enthält jetzt nur noch ausgestellte Rechnungen und Gutschriften. Die Seite zeigt vorher an, wie viele Rechnungen aus welchem Zeitraum enthalten sind und wie viele Entwürfe ausgelassen werden.

## Dunkelmodus und aufgeräumte Oberfläche

- Oben in der Titelleiste wählen Sie unter **Darstellung** zwischen Hell, Dunkel und System. Gedruckte Dokumente und PDFs bleiben immer hell.
- Einheitliche Symbole statt Emoji, deutsche Beträge und Datumsangaben in allen Listen.
- Rechnungs- und Angebotslisten zeigen die zwei wichtigsten Aktionen direkt, alles Weitere steckt im Menü **Mehr**.
- Der Rechnungseditor passt jetzt auch in kleinere Fenster, ohne seitlich zu scrollen.
- Durchgehend „Sie“ als Anrede.

## Weitere Korrekturen

- Fälligkeits- und andere Datumsangaben richten sich nach Ihrer lokalen Zeit. Kurz nach Mitternacht konnte vorher noch der Vortag erscheinen.
- Lokale KI über Ollama: Auch Modelle mit „Denkmodus“ liefern jetzt Rechnungsentwürfe.
- Die Vorlage „Modern“ druckt keinen Hinweis „Status: GoBD-Valide“ mehr.

Rechly Desktop ist Open Source (AGPL-3.0). Ihre Rechnungsdaten werden lokal auf Ihrem Gerät gespeichert.
