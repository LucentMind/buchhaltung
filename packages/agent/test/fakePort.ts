import type { Buchung, Konto, Vorlage } from '@buchhaltung/shared';
import { PortFehler, type BuchhaltungsPort } from '../src/port';

export const KONTEN: Konto[] = [
  { id: 1, nummer: '1200', name: 'Bank', typ: 'aktiv', taxonomiePosition: null, aktiv: true },
  { id: 2, nummer: '4964', name: 'Software-Abos', typ: 'aufwand', taxonomiePosition: null, aktiv: true },
  { id: 3, nummer: '1577', name: 'Abziehbare Vorsteuer nach § 13b UStG 19 %', typ: 'steuer', taxonomiePosition: null, aktiv: true },
  { id: 4, nummer: '1787', name: 'Umsatzsteuer nach § 13b UStG 19 %', typ: 'steuer', taxonomiePosition: null, aktiv: true },
  { id: 5, nummer: '4970', name: 'Nebenkosten des Geldverkehrs', typ: 'aufwand', taxonomiePosition: null, aktiv: true },
  { id: 6, nummer: '0867', name: 'Altkonto', typ: 'eigenkapital_ergebnis', taxonomiePosition: null, aktiv: false },
];

export const BUCHUNG: Buchung = {
  id: 7, jahr: 2026, datum: '2026-03-12', belegnummer: '2026-03-001', text: 'Adobe', herkunft: 'manuell', abschlussSchritt: null, stornoFuerId: null, notiz: null,
  zeilen: [
    { id: 1, konto: '4964', kontoName: 'Software-Abos', seite: 'soll', betragCent: 5999, steuerschluessel: 'RC19_EU', erzeugtDurchSteuer: false },
    { id: 2, konto: '1200', kontoName: 'Bank', seite: 'haben', betragCent: 5999, steuerschluessel: null, erzeugtDurchSteuer: false },
  ],
};

const VORLAGE: Vorlage = { id: 1, name: 'Adobe', textMuster: 'Adobe', gegenkonto: '4964', gegenkontoName: 'Software-Abos', finanzkonto: '1200', finanzkontoName: 'Bank', richtung: 'ausgabe', steuerschluessel: 'RC19_EU', importRegex: null, projektId: null };

/** Zeichnet jeden Aufruf auf; `fehlerBei` lässt eine Methode mit PortFehler scheitern. */
export class FakePort implements BuchhaltungsPort {
  aufrufe: { methode: string; args: unknown[] }[] = [];
  fehlerBei: Partial<Record<keyof BuchhaltungsPort, PortFehler>> = {};
  /** Kalendertag, den heute() liefert (nicht aufgezeichnet). */
  heuteWert = '2026-10-28';
  heute() { return this.heuteWert; }
  private merke<T>(methode: keyof BuchhaltungsPort, args: unknown[], wert: T): T {
    this.aufrufe.push({ methode, args });
    const f = this.fehlerBei[methode];
    if (f) throw f;
    return wert;
  }
  geschaeftsjahre() { return this.merke('geschaeftsjahre', [], [{ id: 1, jahr: 2026, status: 'offen' as const, abgeschlossenAm: null, ebilanzExportiertAm: null, taxonomieVersion: '6.8' }]); }
  konten(nurAktive: boolean) { return this.merke('konten', [nurAktive], nurAktive ? KONTEN.filter((k) => k.aktiv) : KONTEN); }
  saldenliste(jahr: number) { return this.merke('saldenliste', [jahr], [{ konto: '1200', name: 'Bank', saldoCent: 123456 }]); }
  kontenblatt(jahr: number, konto: string) { return this.merke('kontenblatt', [jahr, konto], { konto, zeilen: [] }); }
  buchungenSuchen(suche: Parameters<BuchhaltungsPort['buchungenSuchen']>[0]) { return this.merke('buchungenSuchen', [suche], [BUCHUNG]); }
  buchung(id: number) { return this.merke('buchung', [id], BUCHUNG); }
  belegnummerVorschlag(datum: string) { return this.merke('belegnummerVorschlag', [datum], '2026-03-002'); }
  dashboard(jahr: number) { return this.merke('dashboard', [jahr], { jahr, ergebnisCent: 0 }); }
  pruefungen(jahr: number) { return this.merke('pruefungen', [jahr], [{ code: 'KLAERUNG_OFFEN', grad: 'hinweis', text: '1 offen' }]); }
  abschlussStatus(jahr: number) { return this.merke('abschlussStatus', [jahr], { jahr, abschliessbar: false }); }
  auswertung(jahr: number, art: string) { return this.merke('auswertung', [jahr, art], { art }); }
  vorlagen() { return this.merke('vorlagen', [], [VORLAGE]); }
  anlagen() { return this.merke('anlagen', [], []); }
  afaPlan(anlageId: number, bisJahr: number) { return this.merke('afaPlan', [anlageId, bisJahr], []); }
  klaerungen(status: 'offen' | 'erledigt') { return this.merke('klaerungen', [status], []); }
  fristen(jahr: number) { return this.merke('fristen', [jahr], []); }
  ustva(jahr: number, zeitraum?: string) { return this.merke('ustva', [jahr, zeitraum], {}); }
  protokoll(jahr: number | undefined, limit: number) { return this.merke('protokoll', [jahr, limit], []); }
  einstellungen() { return this.merke('einstellungen', [], { hebesatzProzent: 490, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: null }); }
  stammdaten() { return this.merke('stammdaten', [], { firma: 'Muster GmbH', rechtsform: 'GmbH' as const, strasse: '', hausnummer: '', plz: '', ort: '', registergericht: '', handelsregisternummer: '', bundesland: 'BY' as const, steuernummer: '', finanzamt: '', ustId: '', wirtschaftsId: '', geschaeftsfuehrer: '', gesellschafter: '', steuerlicheBeratung: false, angabenUnterBilanz: '', versteuerung: 'ist' as const }); }
  rechnungen(filter: object) { return this.merke('rechnungen', [filter], []); }
  rechnung(id: number) { return this.merke('rechnung', [id], { id, status: 'entwurf', positionen: [] }); }
  offenePosten(stichtag?: string) { return this.merke('offenePosten', [stichtag], []); }
  kunden() { return this.merke('kunden', [], []); }
  artikel() { return this.merke('artikel', [], []); }
  projekte() { return this.merke('projekte', [], []); }
  projektauswertung(jahr: number, modus: 'jahr' | 'kumuliert', projektId?: number) { return this.merke('projektauswertung', [jahr, modus, projektId], {}); }
  projektZuordnen(buchungIds: number[], projektId: number | null) { return this.merke('projektZuordnen', [buchungIds, projektId], { zugeordnet: buchungIds.length, unveraendert: 0, ohneErfolgskonto: 0 }); }
  anhaenge() { return this.merke('anhaenge', [], [{ id: 4, dateiname: 'rechnung.pdf', mime: 'application/pdf' as const, groesseBytes: 1234, pfad: 'C:/daten/agent/arbeitsordner/1/4.pdf', belegSha256: null }]); }
  buchungErstellen(eingabe: unknown) { return this.merke('buchungErstellen', [eingabe], BUCHUNG); }
  buchungAendern(id: number, eingabe: unknown) { return this.merke('buchungAendern', [id, eingabe], BUCHUNG); }
  buchungStornieren(id: number, datum?: string) { return this.merke('buchungStornieren', [id, datum], { ...BUCHUNG, id: 8, stornoFuerId: id }); }
  buchungLoeschen(id: number) { return this.merke('buchungLoeschen', [id], undefined); }
  belegAnhaengen(buchungId: number, anhangId: number) { return this.merke('belegAnhaengen', [buchungId, anhangId], [{ sha256: 'a'.repeat(64), dateiname: 'rechnung.pdf', mime: 'application/pdf' as const, groesseBytes: 1234 }]); }
  belegEntfernen(buchungId: number, sha256: string) { return this.merke('belegEntfernen', [buchungId, sha256], []); }
  kontoAnlegen(eingabe: unknown) { return this.merke('kontoAnlegen', [eingabe], KONTEN[1]!); }
  kontoAendern(nummer: string, eingabe: unknown) { return this.merke('kontoAendern', [nummer, eingabe], KONTEN[1]!); }
  vorlageAnlegen(eingabe: unknown) { return this.merke('vorlageAnlegen', [eingabe], VORLAGE); }
  vorlageAendern(id: number, eingabe: unknown) { return this.merke('vorlageAendern', [id, eingabe], VORLAGE); }
  vorlageLoeschen(id: number) { return this.merke('vorlageLoeschen', [id], undefined); }
  anlageAnlegen(eingabe: unknown) { return this.merke('anlageAnlegen', [eingabe], { id: 1, kontoName: 'BGA', afaKontoName: 'AfA', bezeichnung: 'Laptop', konto: '0490', afaKonto: '4830', anschaffungDatum: '2026-01-10', anschaffungCent: 150000, nutzungsdauerMonate: 36, methode: 'linear' as const, restwertCent: 0, abgangDatum: null, anschaffungsBuchungId: null, buchwertStartCent: null, buchwertStartJahr: null, projektId: null }); }
  anlageAendern(id: number, eingabe: unknown) { return this.merke('anlageAendern', [id, eingabe], this.anlageAnlegen(eingabe)); }
  anlageLoeschen(id: number) { return this.merke('anlageLoeschen', [id], undefined); }
  klaerungErledigen(id: number) { return this.merke('klaerungErledigen', [id], undefined); }
  abschlussSchrittErzeugen(jahr: number, schritt: string) { return this.merke('abschlussSchrittErzeugen', [jahr, schritt], [BUCHUNG]); }
  rueckstellungSetzen(jahr: number, werte: unknown) { return this.merke('rueckstellungSetzen', [jahr, werte], [BUCHUNG]); }
  jahrAbschliessen(jahr: number) { return this.merke('jahrAbschliessen', [jahr], { id: 1, jahr, status: 'abgeschlossen' as const, abgeschlossenAm: '2026-10-28T10:00:00Z', ebilanzExportiertAm: null, taxonomieVersion: '6.8' }); }
  fristErledigt(jahr: number, art: string, erledigtAm: string | null, notiz: string) { return this.merke('fristErledigt', [jahr, art, erledigtAm, notiz], undefined); }
  einstellungenSchreiben(eingabe: unknown) { return this.merke('einstellungenSchreiben', [eingabe], this.einstellungen()); }
  stammdatenSchreiben(eingabe: unknown) { return this.merke('stammdatenSchreiben', [eingabe], this.stammdaten()); }
  rechnungEntwurfAnlegen(eingabe: unknown) { return this.merke('rechnungEntwurfAnlegen', [eingabe], { id: 1, status: 'entwurf' }); }
  rechnungEntwurfAendern(id: number, eingabe: unknown) { return this.merke('rechnungEntwurfAendern', [id, eingabe], { id, status: 'entwurf' }); }
  kundeAnlegen(eingabe: unknown) { return this.merke('kundeAnlegen', [eingabe], { id: 1 }); }
}
