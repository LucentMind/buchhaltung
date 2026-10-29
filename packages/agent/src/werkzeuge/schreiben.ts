import { tool } from '@anthropic-ai/claude-agent-sdk';
import type { AnlageEingabe, BuchungEingabe, Einstellungen, KontoEingabe, RueckstellungEingabe, Stammdaten, VorlageEingabe } from '@buchhaltung/shared';
import { z } from 'zod';
import type { BuchhaltungsPort } from '../port';
import { ausfuehren } from './ergebnis';
import { AbschlussSchrittZ, AnlageEingabeZ, BuchungEingabeZ, DatumZ, EinstellungenZ, FristArtZ, JahrZ, KontoEingabeZ, KontoZ, RueckstellungZ, StammdatenZ, VorlageEingabeZ } from './schemas';

/** Schreib-Tools laufen über die Freigabekarte; destructiveHint muss gesetzt sein, damit always_ask immer den Callback erreicht. */
const SCHREIBT = { annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false } } as const;
const Id = z.number().int().describe('ID des Datensatzes.');

export function schreibTools(port: BuchhaltungsPort) {
  return [
    tool('buchung_erstellen', 'Legt eine Buchung an. Vorher buchung_vorschau aufrufen und dem Benutzer das Ergebnis nennen. Der Benutzer gibt die Buchung in einer Karte frei.',
      BuchungEingabeZ, async ({ eingabe }) => ausfuehren('buchung_erstellen', () => port.buchungErstellen(eingabe as BuchungEingabe)), SCHREIBT),
    tool('buchung_aendern', 'Ersetzt Kopf und Zeilen einer bestehenden Buchung (nicht bei Abschlussbuchungen).',
      { id: Id, ...BuchungEingabeZ }, async ({ id, eingabe }) => ausfuehren('buchung_aendern', () => port.buchungAendern(id, eingabe as BuchungEingabe)), SCHREIBT),
    tool('buchung_stornieren', 'Erzeugt eine Stornobuchung mit vertauschten Seiten. Die Originalbuchung bleibt.',
      { id: Id, datum: DatumZ.optional().describe('Datum der Stornobuchung; Standard ist das Datum des Originals.') }, async ({ id, datum }) => ausfuehren('buchung_stornieren', () => port.buchungStornieren(id, datum)), SCHREIBT),
    tool('buchung_loeschen', 'Löscht eine Buchung endgültig. Nur wenn der Benutzer das ausdrücklich will; sonst stornieren.',
      { id: Id }, async ({ id }) => ausfuehren('buchung_loeschen', () => { port.buchungLoeschen(id); return { geloescht: id }; }), SCHREIBT),
    tool('beleg_anhaengen', 'Hängt eine im Chat hochgeladene Datei (siehe anhaenge_liste) als Beleg an eine Buchung.',
      { buchungId: Id, anhangId: Id }, async ({ buchungId, anhangId }) => ausfuehren('beleg_anhaengen', () => port.belegAnhaengen(buchungId, anhangId)), SCHREIBT),
    tool('beleg_entfernen', 'Entfernt einen Beleg von einer Buchung.',
      { buchungId: Id, sha256: z.string().regex(/^[0-9a-f]{64}$/) }, async ({ buchungId, sha256 }) => ausfuehren('beleg_entfernen', () => port.belegEntfernen(buchungId, sha256)), SCHREIBT),
    tool('konto_anlegen', 'Legt ein SKR03-Konto an.', KontoEingabeZ, async ({ eingabe }) => ausfuehren('konto_anlegen', () => port.kontoAnlegen(eingabe as KontoEingabe)), SCHREIBT),
    tool('konto_aendern', 'Ändert Name, Typ (nur ohne Buchungen), Taxonomie-Position oder Aktiv-Kennzeichen eines Kontos.',
      { nummer: KontoZ, ...KontoEingabeZ }, async ({ nummer, eingabe }) => ausfuehren('konto_aendern', () => port.kontoAendern(nummer, eingabe as KontoEingabe)), SCHREIBT),
    tool('vorlage_anlegen', 'Legt eine Buchungsvorlage an.', VorlageEingabeZ, async ({ eingabe }) => ausfuehren('vorlage_anlegen', () => port.vorlageAnlegen(eingabe as VorlageEingabe)), SCHREIBT),
    tool('vorlage_aendern', 'Ändert eine Buchungsvorlage.', { id: Id, ...VorlageEingabeZ }, async ({ id, eingabe }) => ausfuehren('vorlage_aendern', () => port.vorlageAendern(id, eingabe as VorlageEingabe)), SCHREIBT),
    tool('vorlage_loeschen', 'Löscht eine Buchungsvorlage; Buchungen bleiben unberührt.', { id: Id }, async ({ id }) => ausfuehren('vorlage_loeschen', () => { port.vorlageLoeschen(id); return { geloescht: id }; }), SCHREIBT),
    tool('anlage_anlegen', 'Erfasst ein Anlagegut für die AfA.', AnlageEingabeZ, async ({ eingabe }) => ausfuehren('anlage_anlegen', () => port.anlageAnlegen(eingabe as AnlageEingabe)), SCHREIBT),
    tool('anlage_aendern', 'Ändert ein Anlagegut (Jahressperre gilt für alle betroffenen AfA-Jahre).', { id: Id, ...AnlageEingabeZ }, async ({ id, eingabe }) => ausfuehren('anlage_aendern', () => port.anlageAendern(id, eingabe as AnlageEingabe)), SCHREIBT),
    tool('anlage_loeschen', 'Löscht ein Anlagegut.', { id: Id }, async ({ id }) => ausfuehren('anlage_loeschen', () => { port.anlageLoeschen(id); return { geloescht: id }; }), SCHREIBT),
    tool('klaerung_erledigen', 'Markiert einen Eintrag der Klärungsliste als erledigt (nachdem die Buchung angelegt wurde).', { id: Id }, async ({ id }) => ausfuehren('klaerung_erledigen', () => { port.klaerungErledigen(id); return { erledigt: id }; }), SCHREIBT),
    tool('abschluss_schritt_erzeugen', 'Erzeugt oder ersetzt die Buchungen eines Abschlussschritts (afa, ust, rueckstellung, ergebnis, verwendung).',
      { jahr: JahrZ, schritt: AbschlussSchrittZ }, async ({ jahr, schritt }) => ausfuehren('abschluss_schritt_erzeugen', () => port.abschlussSchrittErzeugen(jahr, schritt)), SCHREIBT),
    tool('rueckstellung_setzen', 'Überschreibt die berechneten Jahressteuern (KSt, SolZ, GewSt), z. B. mit Werten aus dem Bescheid. Gebuchte Vorauszahlungen zieht die Software ab; ein Überhang wird Forderung auf 1549 (KSt, SolZ) bzw. 1540 (GewSt). Die Werte bleiben gemerkt: abschluss_schritt_erzeugen rechnet danach mit ihnen; zurück zu den berechneten Werten geht es nur auf der Abschluss-Seite.',
      RueckstellungZ, async ({ jahr, kstCent, solzCent, gewstCent }) => ausfuehren('rueckstellung_setzen', () => port.rueckstellungSetzen(jahr, { kstCent, solzCent, gewstCent } as RueckstellungEingabe)), SCHREIBT),
    tool('jahr_abschliessen', 'Schließt das Geschäftsjahr ab (sperrt es). Nur ohne Fehler in den Prüfungen und mit aufgehender Bilanz; vorher abschluss_status prüfen.',
      { jahr: JahrZ }, async ({ jahr }) => ausfuehren('jahr_abschliessen', () => port.jahrAbschliessen(jahr)), SCHREIBT),
    tool('frist_erledigt', 'Setzt oder löscht den Erledigt-Status einer Frist.',
      { jahr: JahrZ, art: FristArtZ, erledigt: z.boolean(), erledigtAm: DatumZ.optional().describe('Standard: heute, wenn erledigt=true.'), notiz: z.string().max(500).default('') },
      async ({ jahr, art, erledigt, erledigtAm, notiz }) => ausfuehren('frist_erledigt', () => {
        const datum = erledigt ? (erledigtAm ?? port.heute()) : null;
        port.fristErledigt(jahr, art, datum, notiz);
        return { jahr, art, erledigtAm: datum };
      }), SCHREIBT),
    tool('einstellungen_schreiben', 'Setzt Hebesatz und steuerliche Verlustvorträge.', EinstellungenZ, async ({ eingabe }) => ausfuehren('einstellungen_schreiben', () => port.einstellungenSchreiben(eingabe as Einstellungen)), SCHREIBT),
    tool('stammdaten_schreiben', 'Ändert einzelne Felder der Stammdaten; nicht übergebene Felder bleiben unverändert.', StammdatenZ, async ({ eingabe }) => ausfuehren('stammdaten_schreiben', () => port.stammdatenSchreiben(eingabe as Partial<Stammdaten>)), SCHREIBT),
  ];
}
