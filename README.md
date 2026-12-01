# Buchhaltung für kleine GmbHs

Lokale doppelte Buchführung nach SKR03 als Web-App: Buchen, Bank-Import, Anlagen mit AfA, Jahresabschluss,
E-Bilanz (XBRL), ELSTER-Ausfüllhilfe und ein KI-Assistent. Daten bleiben auf dem eigenen Rechner (SQLite).

![Übersicht](docs/bilder/uebersicht.png)

## Für wen ist das?

- GmbH, Kleinstkapitalgesellschaft nach § 267a HGB, Geschäftsjahr = Kalenderjahr.
- Kontenrahmen SKR03; eine Firma je Datenordner.
- Steuernummern aller Bundesländer; ELSTER-Zeilen für Umsatz-, Körperschaft- und Gewerbesteuer und Ausfüllhilfe für die Umsatzsteuer-Voranmeldung.
- Nicht abgedeckt: UG (haftungsbeschränkt) mit gesetzlicher Rücklage, Einzelunternehmen/EÜR, größere Größenklassen, andere Kontenrahmen.

Die Software ersetzt keine steuerliche Beratung.

## Voraussetzungen

Node 22, pnpm 11 (`corepack enable`).

## Schnellstart mit Demo-Daten

```bash
pnpm install
pnpm demo                                   # legt ./data-demo mit der erfundenen Muster GmbH an
BUCHHALTUNG_DATA=./data-demo pnpm start     # http://127.0.0.1:3737
```

Unter Windows (PowerShell): `$env:BUCHHALTUNG_DATA = './data-demo'; pnpm start`.

## Eigene Buchhaltung

```bash
pnpm start          # baut die Oberfläche und startet http://127.0.0.1:3737
```

Beim ersten Start sind die Stammdaten leer; unter „Einstellungen → Firma und Steuern“ Firma, Anschrift, Register,
Bundesland und Steuernummer eintragen. Daten liegen in `./data/` (anders: Umgebungsvariable `BUCHHALTUNG_DATA`).
Bei jedem Start wird `buchhaltung.sqlite.bak-<Zeitstempel>` geschrieben; die neuesten 10 bleiben erhalten. Das schützt
nur vor fehlerhaften Migrationen; für eine Sicherung außerhalb des Rechners siehe „Datensicherung“.

## Datensicherung

Unter „Einstellungen → Datensicherung“ einen Zielordner außerhalb des Datenordners eintragen, etwa auf einer externen
Platte oder in einem von OneDrive/Dropbox synchronisierten Ordner. Die App selbst lädt nichts hoch.

- **Wann:** Der Knopf „Jetzt sichern“ sichert immer. Automatisch gesichert wird beim Beenden des Servers und nach
  Jahresabschluss, Excel-Import und Bank-Import-Übernahme, jeweils nur, wenn sich seit der letzten Sicherung etwas
  geändert hat. Liegt die letzte Sicherung mehr als 7 Tage zurück, erscheint ein Hinweis auf der Übersicht.
- **Beenden:** den Server mit Strg+C beenden; dann wartet er bis zu 20 Sekunden auf die Sicherung. Das Schließen des
  Konsolenfensters ist nur ein Versuch: Windows beendet den Prozess dann nach wenigen Sekunden, eine längere Sicherung
  kann dabei abbrechen.
- **Was:** je Sicherung eine Datei `buchhaltung-JJJJ-MM-TTTHHMMSS.zip` mit Datenbank, `belege/`, `exports/`,
  `agent/arbeitsordner/` und `manifest.json` (Prüfsummen, Jahre, Buchungszahlen). Nicht enthalten sind die
  SDK-Transkripte des Assistenten unter `~/.claude/projects/`; ohne sie startet der Assistent nach einer
  Wiederherstellung eine frische Sitzung, der sichtbare Verlauf bleibt.
- **Aufbewahrung im Ziel:** die 10 neuesten, je Monat der letzten 12 Monate die letzte und je Jahr die letzte für immer.
  Andere Dateien im Zielordner bleiben unberührt.
- **Prüfen:** „Daten prüfen“ kontrolliert Datenbank und Belegdateien; jede Sicherung lässt sich in der Liste prüfen,
  ohne sie wiederherzustellen.
- **Wiederherstellen:** in der Liste „Wiederherstellen …“ oder ein Archiv hochladen; die Vorschau stellt Jahre und
  Buchungszahlen gegenüber, zur Bestätigung das Datum der Sicherung eintippen. Ein Neustart ist nicht nötig.
- **Sicherheitssicherung:** Vor dem Wiederherstellen und vor einem Excel-Import mit „ersetzen“ legt die App eine
  Sicherheitssicherung im Datenordner unter `sicherungen/` an, die nie automatisch gelöscht wird. Ist der Zielordner
  erreichbar, liegt zusätzlich eine Kopie dort.

**Notweg ohne App** (wenn der Server etwa wegen einer beschädigten Datenbank nicht mehr startet): Server stoppen, im
Datenordner `buchhaltung.sqlite`, `buchhaltung.sqlite-wal`, `buchhaltung.sqlite-shm` sowie die Ordner `belege/`,
`exports/` und `agent/arbeitsordner/` beiseitelegen, das Archiv in den Datenordner entpacken, `manifest.json` löschen.
Heißt die Datenbank im Archiv anders (ältere Stände), sie in `buchhaltung.sqlite` umbenennen. Dann `pnpm start`.

## Entwicklung

```bash
pnpm dev:server     # Fastify mit Neustart bei Änderungen (öffnet keinen Browser)
pnpm dev:web        # Vite auf http://localhost:5173 mit Proxy auf /api
pnpm test           # alle Tests
pnpm typecheck
pnpm agent:probe    # Probelauf des Assistenten mit echter Anmeldung
```

### Prüfumgebung für die Oberfläche

Nie gegen die eigenen Daten klicken. Stattdessen eine Kopie anlegen und einen zweiten Server starten:

```bash
pnpm ui:kopie -- .ui-kopie
```

Dann in der Vorschau „kopie-server“ (Port 3838) und „kopie-web“ (Port 5174) starten, oder von Hand mit
`BUCHHALTUNG_PORT=3838 BUCHHALTUNG_WEB_PORT=5174 BUCHHALTUNG_DATA=./.ui-kopie` für den Server und
`BUCHHALTUNG_WEB_PORT=5174 BUCHHALTUNG_API=http://127.0.0.1:3838` für Vite. Für die Demo gibt es „demo-server“
(3939) und „demo-web“ (5175). Screenshots aller Seiten in 1440, 1100 und 390 px:

```bash
pnpm ui:screenshots -- http://localhost:5174 ui-screenshots/aktuell 2026
```

### Vor dem Veröffentlichen

`pnpm pruefe:veroeffentlichung` durchsucht alle Git-Objekte nach IBANs, API-Keys und privaten Schlüsseln, nach den
Einträgen der lokalen, nicht versionierten Datei `.sperrliste` (eine Zeile je Wert, `re:` für reguläre Ausdrücke)
und mit `--aus-datenbank data/buchhaltung.sqlite` nach Stammdaten und Beträgen der eigenen Buchhaltung.
`--baum` prüft nur die Arbeitsdateien. `pnpm hooks:einrichten` hängt die Prüfung als `pre-push`-Hook ein.

## Oberfläche

Seitenleiste mit Gruppen (Laufend, Bücher, Jahresabschluss, System) und Zählern; Kopfleiste mit Suche (Strg+K),
Geschäftsjahr mit Status und „+ Buchung“. Tokens und Regeln: `packages/web/src/stil/tokens.css`. Rot nur für Fehler
und Überfälliges, Salden als S/H, Datum TT.MM.JJJJ.

![Buchen](docs/bilder/buchen.png)

## Excel-Archiv importieren

Für den Umstieg aus einer Tabellenkalkulation: über „Einstellungen → Excel-Archiv importieren“ oder

```bash
pnpm migrate -- --datei archiv.xls [--ersetzen]
```

Erwartet wird ein Tabellenblatt mit einer Kopfzeile, die „Soll“ (Spalte C, Betrag) und „Text“ (Spalte J) enthält;
Spalte H „Konto“ ist das Soll-, Spalte E „G.Konto“ das Habenkonto, F die Belegnummer, G das Datum (TT.MM.JJJJ oder
Excel-Datum). Optional K/L Netto und USt, M ein Steuerschlüssel (z. B. VST19). Eröffnungswerte stehen als Zeilen mit
Belegnummer „EB“ gegen Konto 9000 und Text „EB-Wert (Abschluss JJJJ)“. Ein Beispiel liegt in
`packages/server/test/fixtures/archiv-beispiel.xls` (erzeugt von `packages/server/scripts/beispielarchiv.ts`).
Der Bericht liegt danach in `data/exports/import-bericht.md`.

### Nach dem Import: Ergebnisübernahme

Das Archiv kennt keine Ergebnisverwendung. Unter „Abschluss“ erscheint die Kachel „Ergebnisübernahme für migrierte
Jahre“; sie bucht je Archivjahr das Jahresergebnis (Sammelkonto 9990) und den Verlustvortrag (0868) nach, ohne die
Jahre zu entsperren. Danach das letzte Archivjahr über den Abschlussablauf abschließen.

## Abschluss eines Jahres

Seite „Abschluss“: Steuerparameter (Hebesatz, steuerliche Verlustvorträge) pflegen, Prüfungen beheben, dann die
Schritte AfA, Umsatzsteuer-Verrechnung, Steuerrückstellungen, Ergebnisbuchung und Ergebnisverwendung erzeugen. Jeder
Schritt zeigt `offen`, `aktuell`, `veraltet` oder `entfällt`; nach Nachbuchungen die veralteten Schritte erneut
erzeugen.
Steuervorauszahlungen werden unterjährig als Aufwand gebucht (2200 KSt, 2208 SolZ, 4320 GewSt an Bank). Die
Steuerrückstellung bucht nur die Differenz zur berechneten Jahressteuer; ein Überhang wird als Forderung gebucht
(1549 für KSt und SolZ, 1540 für GewSt). Nachzahlungen und Erstattungen für Vorjahre gehören auf 2203/2204 (KSt),
2209/2210 (SolZ) und 2281 (GewSt), nicht auf 2200/2208/4320, sonst zählen sie als Vorauszahlung des laufenden Jahres.
Überschriebene Jahressteuern (etwa aus dem Bescheid) bleiben gemerkt: spätere Vorauszahlungen machen den Schritt
veraltet, „erneut erzeugen“ rechnet mit den gemerkten Werten, „Berechnete Werte verwenden“ verwirft sie. Die
Steuerparameter (Hebesatz, Verlustvorträge mit Standjahr) müssen vor dem ersten Gewinnjahr gepflegt sein; für Jahre
bis zum Standjahr wird keine Rückstellung berechnet, eine dort schon gebuchte bleibt stehen. In einem seit dem Abschluss
unveränderten Jahr gilt die gebuchte Rückstellung, auch wenn sich Steuerparameter ändern. Dashboard und
Seitenleiste zählen nur Fehler, die jetzt zu beheben sind; offene Abschlussschritte stehen auf der Abschluss-Seite.
„Jahr abschließen“ ist nur ohne Fehler und mit aufgehender Bilanz möglich.

![Abschluss](docs/bilder/abschluss.png)

## Bank-Import

Seite „Bank-Import“: CSV der Bank wählen, „Datei prüfen“, ein Profil mit Spaltenzuordnung anlegen (einmalig je Bank),
Vorschau laden, Zeilen bestätigen oder in die Klärungsliste geben, „Übernehmen“. Der letzte Saldo der Datei wird als
Kontoauszugssaldo gespeichert und in den Prüfungen gegen den Buchsaldo geprüft.

## Stammdaten, Belege, Exporte

- **Einstellungen → Firma und Steuern:** Firma, Anschrift, Handelsregister, Bundesland und Steuernummer in der Form
  des Landes (z. B. Bayern `181/815/08155`, daraus die ELSTER-Form `9181081508155`), Steuerparameter. Darunter die
  **E-Bilanz-Zuordnung** (Konto → Taxonomie-Position) und **Konto aus SKR03 übernehmen**.
- **Belege:** In der Buchungsmaske eine Datei wählen (PDF, PNG, JPG, bis 20 MB); im Journal über 📎 öffnen,
  hinzufügen, entfernen. Ablage in `data/belege/<SHA-256>`.
- **Belegeingang:** Seite „Belegeingang“ (Laufend). Viele PDFs und Bilder auf einmal ablegen oder nach `data/eingang/` legen (alle 5 Minuten übernommen und danach dort gelöscht, die Belege liegen dann in `data/belege/`; ungültige Dateien landen mit Grund in `data/eingang/abgelehnt/`). Datum, Betrag, Aussteller und Rechnungsnummer kommen aus der Textebene des PDFs, bei Scans und Fotos auf Wunsch von Claude. Je Beleg ein Vorschlag mit Stufe (sicher, möglich, mehrdeutig, kein Treffer) und Gründen; „Alle sicheren zuordnen“ hängt die sicheren auf einmal an, Zuordnungen stehen im Protokoll („Belegeingang“), auch in abgeschlossenen Jahren ohne Entsperren. Belege ohne Treffer warten; nach jedem Bank-Import wird neu abgeglichen. „Buchung anlegen“ öffnet die Buchungsmaske vorbefüllt.
- **Exporte:** E-Bilanz prüfen, XBRL-Datei (`data/exports/ebilanz-JJJJ.xbrl`) oder Kontensalden
  (`ebilanz-kontensalden-JJJJ.xlsx/.csv`) für eBilanz-Online erzeugen; Fristen mit Status; Liste der erzeugten Dateien.
- **ELSTER:** Anleitung für Mein ELSTER (Umsatz-, Körperschaft-, Gewerbesteuer): je Seite der ELSTER-Navigation die
  Zeilen mit Kopier-Knopf und Aktion; auch als PDF. Zeilen je Jahr in `packages/shared/src/elster/JJJJ.ts`.
- **PDF/CSV:** Knöpfe auf Auswertungen, Konten, Journal und Protokoll.
- **Auslandseinkäufe:** Steuerschlüssel IGE19 (innergemeinschaftlicher Erwerb, ELSTER Kz 89/761), RC19_EU
  (§ 13b Abs. 1, Kz 846/847) und RC19_DRITT (§ 13b Abs. 2 Nr. 1, Kz 852/853); Vorsteuer § 13b in Kz 467. Betrag netto
  eingeben.

### Taxonomie aktualisieren

Neue HGB-Taxonomie von esteuer.de laden (Shell `de-gaap-ci-JJJJ-04-01-shell-fiscal.zip`), entpacken und
`pnpm taxonomie:auszug -- --shell <…-shell-fiscal-microbilg.xlsx> --version <x.y> --datum JJJJ-04-01` ausführen;
danach die Version in `packages/shared/src/taxonomie/index.ts` und `standardTaxonomie`
(`packages/server/src/dienste/geschaeftsjahre.ts`) eintragen.

## USt-Voranmeldung

Seite „USt-Voranmeldung“ (Gruppe Laufend): je Geschäftsjahr den Voranmeldungszeitraum laut Finanzamt wählen
(monatlich, vierteljährlich, keine) und ob eine Dauerfristverlängerung besteht. Die App schlägt den Zeitraum aus der
Vorjahressteuer vor (ab 2025: bis 2.000 € Befreiung möglich, bis 9.000 € vierteljährlich). Je Zeitraum zeigt sie die
Kennzahlen mit Kopier-Knopf für Mein ELSTER (Bemessungsgrundlagen volle Euro; Kz 83 rechnet sie wie ELSTER) und
als PDF.

Ablauf: in Mein ELSTER übermitteln, dann „Als übermittelt markieren“ (speichert die Kennzahlen als Schnappschuss) und
„Zahlung buchen“. Vorauszahlungen eines Zeitraums des laufenden Jahres gehen auf 1780, die im Folgejahr gezahlte
Dezember- bzw. Q4-Voranmeldung auf 1790. Die Sondervorauszahlung (1/11) wird auf 1781 gebucht und im Dezember als
Kz 39 abgezogen. Ändern sich Buchungen eines übermittelten Zeitraums, zeigt die App „abweichend“ mit der Differenz je
Kennzahl; nach einer berichtigten Voranmeldung erneut markieren. Sind alle Zeiträume eines Jahres markiert, nimmt die
Jahreserklärung das Vorauszahlungssoll aus den Voranmeldungen. Die Kennzahlen sind „ungeprüft“, bis sie in Mein
ELSTER gesehen und in `packages/shared/src/elster/JJJJ.ts` bestätigt wurden.

## Rechnungen und offene Posten

1. Stammdaten vollständig ausfüllen (Registergericht, HRB, Geschäftsführer, Steuernummer oder USt-IdNr.) und unter „Versteuerung“ Ist oder Soll wählen.
2. Einstellungen → Rechnungen: Bankverbindung, Kontakt, Logo, Zahlungsziel. Beim Umstieg aus einem anderen Programm unter „Letzte vergebene Nummer“ dessen letzte Rechnungsnummer eintragen (z. B. 11, dann heißt die nächste Rechnung R-00012).
3. Kunden & Artikel: Kunden anlegen (Bestandskunden mit ihrer bisherigen Nummer, z. B. K-00001), Format je Kunde: ZUGFeRD, XRechnung (mit Leitweg-ID) oder PDF.
4. Rechnungen: Entwurf, Vorschau, Festschreiben. Festgeschriebene Rechnungen sind unveränderlich; Korrektur oder Storno erzeugen eine eigene Rechnung.
5. Zahlungen kommen über den Bank-Import (Vorschlag „Zahlung zu R-…“) oder „Zahlung erfassen“. Offene Rechnungen aus dem bisherigen Programm als Altposten erfassen.

Einschränkung: Steuerfreie Positionen (0 %) werden noch nicht unterstützt – Rechnungen, Artikel und Altposten mit 0 % lassen sich nicht festschreiben bzw. anlegen, weil steuerfreie Inlandsumsätze in der USt-Voranmeldung noch nicht abgebildet sind.

Ab 2027 (Vorjahresumsatz über 800.000 €) bzw. 2028 müssen Rechnungen an Unternehmen im Inland E-Rechnungen sein. `pnpm pruefe:erechnung` prüft Beispielrechnungen mit KoSIT-Validator und veraPDF, wenn beide unter `tools/` liegen.

## Projekte

Unter **Bücher → Projekte** steht das Ergebnis je Projekt (z. B. je Kunde, Produkt oder Geschäftsbereich).

- **Zuordnen:** Jede Buchung mit Ertrags- oder Aufwandskonto gehört zu genau einem Projekt oder ist „allgemein“. Das Projekt wird in der Buchungsmaske gewählt, kommt aus der Vorlage, dem Standardprojekt des Kunden (Rechnungen) oder wird im Journal umgehängt – einzeln in der Aufklappzeile oder für die ganze gefilterte Liste mit „Projekt zuordnen …“. Umhängen ändert keine Buchung und geht auch in abgeschlossenen Jahren; jede Änderung steht im Projektverlauf.
- **Umlage:** Allgemeine Kosten und Erträge werden je Jahr nach Umsatzanteil auf die Projekte verteilt, ab dem eingestellten Startjahr (Standard: erstes Geschäftsjahr). Jahre davor und Jahre ohne Projektumsatz bleiben „Firma, nicht verteilt“. Ertragsteuern werden nie verteilt. Summe der Projektergebnisse + nicht verteilt + Ertragsteuer = Jahresergebnis der GuV.
- **Auswertung:** Vergleich aller Projekte (Jahr oder kumuliert), Detail mit Monatsverlauf, Kostenkategorien (im Kontenplan je Konto änderbar), Anlagen und AfA. Export als PDF-Bericht oder CSV.
- **Noch nicht enthalten:** Warenbestand und Inventur (Teil 2).

## Assistent

Rechts in jeder Seite lässt sich mit „Assistent“ (oder Alt+A) eine Chat-Leiste öffnen. Der Assistent läuft auf dem
Claude Agent SDK, liest die Buchhaltung über fachliche Werkzeuge und legt nach Freigabe Buchungen, Konten, Vorlagen,
Anlagen, Klärungen und Abschlussschritte an. Jede Schreibaktion erscheint als Karte, die bestätigt, bearbeitet oder
abgelehnt wird; Löschen, Storno und Jahresabschluss verlangen zusätzlich ein Häkchen. Belege (PDF, PNG, JPEG) können
im Chat hochgeladen werden; der Assistent liest sie und schlägt die Buchung vor. Der Firmenname im System-Prompt
kommt aus den Stammdaten.

**Anmeldung:** Die Anwendung speichert keine Zugangsdaten. Das SDK nutzt die auf dem Rechner vorhandene Anmeldung:
entweder den Login der Claude-Code-Binary (`claude auth login`, Verbrauch zählt auf das Abo-Kontingent) oder einen
API-Key in `ANTHROPIC_API_KEY` (Abrechnung nach Verbrauch). Ein gesetzter API-Key hat Vorrang. Die aktive Quelle
steht in der Leiste und unter Einstellungen → Assistent.

**Kosten:** Je Unterhaltung gilt ein Budget (Standard 5 USD, Einstellungen → Assistent), das für die gesamte
Unterhaltung zählt. Die Leiste zeigt die geschätzten Kosten der Unterhaltung und je Antwort; nach Erreichen des
Budgets lässt es sich erhöhen. Modell je Unterhaltung: Claude Opus 5.5 (Standard) oder Claude Sonnet 5.5.
Das Lesen im Belegeingang zählt nicht auf das Budget einer Unterhaltung, sondern auf einen eigenen Monatsdeckel (Einstellungen → Belegeingang: Modus manuell oder automatisch, Deckel Standard 2 USD, Modell Standard Sonnet 5.5). `pnpm agent:probe` prüft auch diesen Lauf.

**Grenzen:** Der Assistent entsperrt keine Jahre, importiert keine Bank-CSV, erzeugt keine Exporte und hat keinen
Zugriff auf Dateien außer den im Chat hochgeladenen. MCP-Server und claude.ai-Connectoren des Kontos werden in seiner
Sitzung nicht geladen.

**Daten:** Verlauf und Anhänge liegen in `data/` (`agent_*`-Tabellen, `data/agent/arbeitsordner/`). Das SDK legt
seine Transkripte unter `~/.claude/projects/` ab; fehlen sie, startet die nächste Nachricht eine frische SDK-Sitzung,
der sichtbare Verlauf bleibt.

**Probelauf:** `pnpm agent:probe` startet eine echte Sitzung (mit der vorhandenen Anmeldung, verursacht geringe
Kosten) gegen einen Fake-Port mit festen Beispielwerten und eine erzeugte Beispiel-PDF und endet mit `PROBE OK`
(Exit-Code 0) oder `PROBE FEHLGESCHLAGEN`.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Die Software ersetzt keine steuerliche Beratung; Nutzung auf eigene Verantwortung.
