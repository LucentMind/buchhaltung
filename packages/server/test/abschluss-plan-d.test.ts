import { describe, expect, it } from 'vitest';
import {
  Abschluss,
  ABGESCHLOSSEN_HINWEIS,
  ABGESCHLOSSEN_OHNE_HINWEIS,
  STANDJAHR_GEBUCHT_HINWEIS,
  STANDJAHR_HINWEIS,
  UEBERSCHRIEBEN_GEDECKT_HINWEIS,
  UEBERSCHRIEBEN_HINWEIS,
} from '../src/dienste/abschluss';
import { JahrGesperrtFehler, ValidierungsFehler } from '../src/fehler';
import { Anlagen } from '../src/dienste/anlagen';
import { Buchungen } from '../src/dienste/buchungen';
import { schreibeEinstellungen } from '../src/dienste/einstellungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { saldoBis } from '../src/dienste/salden';
import { testDb } from './helfer';

const zeile = (konto: string, seite: 'soll' | 'haben', betragCent: number) => ({ konto, seite, betragCent, steuerschluessel: null, erzeugtDurchSteuer: false });

/** Gewinnjahr 2025 mit 100.000 € Nettoerlös und einer KSt-Vorauszahlung (2200 an 1200). */
function gewinnjahrMitVorauszahlung(kstVorauszahlungCent: number, standJahr: number | null = 2024, gewstVorauszahlungCent = 0) {
  const db = testDb();
  const jahre = new Geschaeftsjahre(db);
  const buchungen = new Buchungen(db, jahre);
  const abschluss = new Abschluss(db, jahre, buchungen, new Anlagen(db, jahre));
  schreibeEinstellungen(db, { hebesatzProzent: 400, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: standJahr });
  buchungen.erstellen({ art: 'manuell', datum: '2025-01-02', text: 'Stammkapital', zeilen: [zeile('1200', 'soll', 2_500_000), zeile('0800', 'haben', 2_500_000)] });
  buchungen.erstellen({ art: 'einfach', datum: '2025-03-15', text: 'Erlös', richtung: 'einnahme', bruttoCent: 11_900_000, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'UST19', vorlageId: null });
  if (kstVorauszahlungCent > 0) {
    buchungen.erstellen({ art: 'manuell', datum: '2025-06-10', text: 'KSt-Vorauszahlung', zeilen: [zeile('2200', 'soll', kstVorauszahlungCent), zeile('1200', 'haben', kstVorauszahlungCent)] });
  }
  if (gewstVorauszahlungCent > 0) {
    buchungen.erstellen({ art: 'manuell', datum: '2025-06-11', text: 'GewSt-Vorauszahlung', zeilen: [zeile('4320', 'soll', gewstVorauszahlungCent), zeile('1200', 'haben', gewstVorauszahlungCent)] });
  }
  return { db, jahre, buchungen, abschluss };
}

describe('Steuerrückstellung mit Vorauszahlungen', () => {
  it('zieht die KSt-Vorauszahlung von der Rückstellung ab', () => {
    const { db, abschluss } = gewinnjahrMitVorauszahlung(1_000_000);
    const h = abschluss.steuerHerleitung(2025);
    expect(h.gueltig).toBe(true);
    expect(h.steuern.steuerlichesErgebnisCent).toBe(10_000_000);
    expect(h.steuern.kst.steuerCent).toBe(1_500_000);
    expect(h.vorauszahlungen).toEqual({ kstCent: 1_000_000, solzCent: 0, gewstCent: 0 });
    expect(h.rueckstellung).toEqual({ kstCent: 500_000, solzCent: 82_500, gewstCent: 1_400_000 });
    expect(h.erstattung).toEqual({ kstCent: 0, solzCent: 0, gewstCent: 0 });
    expect(abschluss.soll(2025, 'rueckstellung')).toEqual([{ datum: '2025-12-31', text: 'Steuerrückstellungen 2025', zeilen: [
      zeile('2200', 'soll', 500_000), zeile('2208', 'soll', 82_500), zeile('4320', 'soll', 1_400_000), zeile('0955', 'haben', 1_982_500),
    ] }]);
    abschluss.ausfuehren(2025, 'rueckstellung');
    expect(abschluss.schrittStatus(2025, 'rueckstellung').status).toBe('aktuell');
    expect(saldoBis(db, '2200', '2025-12-31')).toBe(1_500_000);
    expect(saldoBis(db, '0955', '2025-12-31')).toBe(-1_982_500);
  });

  it('bucht einen Erstattungsanspruch auf 1549, wenn zu viel KSt vorausgezahlt wurde', () => {
    const { db, abschluss } = gewinnjahrMitVorauszahlung(2_000_000);
    const h = abschluss.steuerHerleitung(2025);
    expect(h.rueckstellung).toEqual({ kstCent: 0, solzCent: 82_500, gewstCent: 1_400_000 });
    expect(h.erstattung).toEqual({ kstCent: 500_000, solzCent: 0, gewstCent: 0 });
    expect(abschluss.soll(2025, 'rueckstellung')).toEqual([{ datum: '2025-12-31', text: 'Steuerrückstellungen 2025', zeilen: [
      zeile('2208', 'soll', 82_500), zeile('4320', 'soll', 1_400_000), zeile('1549', 'soll', 500_000), zeile('2200', 'haben', 500_000), zeile('0955', 'haben', 1_482_500),
    ] }]);
    abschluss.ausfuehren(2025, 'rueckstellung');
    expect(abschluss.schrittStatus(2025, 'rueckstellung').status).toBe('aktuell');
    expect(saldoBis(db, '2200', '2025-12-31')).toBe(1_500_000);
    expect(saldoBis(db, '1549', '2025-12-31')).toBe(500_000);
    expect(abschluss.steuerHerleitung(2025).steuern.steuerlichesErgebnisCent).toBe(10_000_000);
  });

  it('bleibt nach der Ergebnisbuchung aktuell', () => {
    const { abschluss } = gewinnjahrMitVorauszahlung(1_000_000);
    abschluss.ausfuehren(2025, 'ust');
    abschluss.ausfuehren(2025, 'rueckstellung');
    abschluss.ausfuehren(2025, 'ergebnis');
    expect(abschluss.vorauszahlungen(2025)).toEqual({ kstCent: 1_000_000, solzCent: 0, gewstCent: 0 });
    expect(abschluss.schrittStatus(2025, 'rueckstellung').status).toBe('aktuell');
  });

  it('überschriebene Beträge sind Jahressteuern; Vorauszahlungen werden auch dort abgezogen', () => {
    const { abschluss } = gewinnjahrMitVorauszahlung(1_000_000);
    const b = abschluss.rueckstellungUeberschreiben(2025, { kstCent: 1_200_000, solzCent: 66_000, gewstCent: 0 });
    expect(b[0]!.zeilen.map((z) => [z.konto, z.seite, z.betragCent])).toEqual([['2200', 'soll', 200_000], ['2208', 'soll', 66_000], ['0955', 'haben', 266_000]]);
    expect(abschluss.schrittStatus(2025, 'rueckstellung')).toMatchObject({ status: 'aktuell', hinweis: 'Beträge manuell überschrieben' });
  });

  it('ohne Vorauszahlung bleibt das bisherige Verhalten', () => {
    const { abschluss } = gewinnjahrMitVorauszahlung(0);
    expect(abschluss.soll(2025, 'rueckstellung')[0]!.zeilen).toEqual([zeile('2200', 'soll', 1_500_000), zeile('2208', 'soll', 82_500), zeile('4320', 'soll', 1_400_000), zeile('0955', 'haben', 2_982_500)]);
  });

  it('Jahr bis zum Standjahr des Verlustvortrags: keine Rückstellung, Hinweis', () => {
    const { abschluss } = gewinnjahrMitVorauszahlung(0, 2025);
    const h = abschluss.steuerHerleitung(2025);
    expect(h.gueltig).toBe(false);
    expect(h.hinweise).toEqual([STANDJAHR_HINWEIS]);
    expect(h.kette).toEqual([]);
    expect(h.steuern.summeCent).toBe(0);
    expect(abschluss.soll(2025, 'rueckstellung')).toEqual([]);
    expect(abschluss.schrittStatus(2025, 'rueckstellung')).toMatchObject({ status: 'entfaellt', hinweis: STANDJAHR_HINWEIS });
  });

  it('Vorauszahlung genau in Höhe der Steuer ergibt Erstattung 0, nicht -0', () => {
    const { abschluss } = gewinnjahrMitVorauszahlung(1_500_000);
    const h = abschluss.steuerHerleitung(2025);
    for (const feld of ['kstCent', 'solzCent', 'gewstCent'] as const) expect(Object.is(h.erstattung[feld], 0)).toBe(true);
  });

  it('bucht einen Erstattungsanspruch auf 1540, wenn zu viel GewSt vorausgezahlt wurde', () => {
    const { abschluss } = gewinnjahrMitVorauszahlung(0, 2024, 2_000_000);
    const h = abschluss.steuerHerleitung(2025);
    expect(h.erstattung).toEqual({ kstCent: 0, solzCent: 0, gewstCent: 600_000 });
    expect(h.rueckstellung).toEqual({ kstCent: 1_500_000, solzCent: 82_500, gewstCent: 0 });
    const zeilen = abschluss.soll(2025, 'rueckstellung')[0]!.zeilen;
    expect(zeilen).toContainEqual(zeile('1540', 'soll', 600_000));
    expect(zeilen).toContainEqual(zeile('4320', 'haben', 600_000));
    expect(zeilen).toContainEqual(zeile('0955', 'haben', 1_582_500));
  });

  it('Überschreiben ist im Jahr bis zum Standjahr abgelehnt', () => {
    const { abschluss } = gewinnjahrMitVorauszahlung(0, 2025);
    expect(() => abschluss.rueckstellungUeberschreiben(2025, { kstCent: 1, solzCent: 0, gewstCent: 0 })).toThrow(new ValidierungsFehler(STANDJAHR_HINWEIS));
  });
});

describe('Überschriebene Rückstellung', () => {
  const kstVz = (betragCent: number, datum = '2025-11-10') => ({ art: 'manuell' as const, datum, text: 'KSt-Vorauszahlung', zeilen: [zeile('2200', 'soll', betragCent), zeile('1200', 'haben', betragCent)] });

  it('merkt sich die Jahressteuern und rechnet mit späteren Vorauszahlungen neu', () => {
    const { buchungen, abschluss } = gewinnjahrMitVorauszahlung(1_000_000);
    const werte = { kstCent: 1_200_000, solzCent: 66_000, gewstCent: 0 };
    abschluss.rueckstellungUeberschreiben(2025, werte);
    expect(abschluss.steuerHerleitung(2025).ueberschrieben).toEqual(werte);
    buchungen.erstellen(kstVz(100_000));
    expect(abschluss.schrittStatus(2025, 'rueckstellung')).toMatchObject({ status: 'veraltet', hinweis: UEBERSCHRIEBEN_HINWEIS });
    const b = abschluss.ausfuehren(2025, 'rueckstellung');
    expect(b[0]!.zeilen.map((z) => [z.konto, z.seite, z.betragCent])).toEqual([['2200', 'soll', 100_000], ['2208', 'soll', 66_000], ['0955', 'haben', 166_000]]);
    expect(abschluss.schrittStatus(2025, 'rueckstellung')).toMatchObject({ status: 'aktuell', hinweis: UEBERSCHRIEBEN_HINWEIS });
  });

  it('von den Vorauszahlungen gedeckte Beträge: Schritt entfällt statt offen', () => {
    const { abschluss } = gewinnjahrMitVorauszahlung(1_000_000);
    expect(abschluss.rueckstellungUeberschreiben(2025, { kstCent: 1_000_000, solzCent: 0, gewstCent: 0 })).toEqual([]);
    expect(abschluss.schrittStatus(2025, 'rueckstellung')).toMatchObject({ status: 'entfaellt', hinweis: UEBERSCHRIEBEN_GEDECKT_HINWEIS });
    // Die übrigen Schritte sind in diesem Aufbau offen; der Rückstellungsschritt darf keinen Fehler beisteuern.
    const schrittFehler = abschluss.pruefungen(2025).filter((p) => p.code === 'SCHRITT_OFFEN' || p.code === 'SCHRITT_VERALTET');
    expect(schrittFehler.map((p) => p.text)).not.toContainEqual(expect.stringContaining('Steuerrückstellungen'));
  });

  it('Zurücksetzen bucht wieder die berechneten Werte', () => {
    const { abschluss } = gewinnjahrMitVorauszahlung(1_000_000);
    abschluss.rueckstellungUeberschreiben(2025, { kstCent: 1_200_000, solzCent: 66_000, gewstCent: 0 });
    const b = abschluss.rueckstellungZuruecksetzen(2025);
    expect(b[0]!.zeilen.map((z) => [z.konto, z.seite, z.betragCent])).toEqual([['2200', 'soll', 500_000], ['2208', 'soll', 82_500], ['4320', 'soll', 1_400_000], ['0955', 'haben', 1_982_500]]);
    expect(b[0]!.notiz).toBeNull();
    expect(abschluss.steuerHerleitung(2025).ueberschrieben).toBeNull();
    expect(abschluss.schrittStatus(2025, 'rueckstellung')).toMatchObject({ status: 'aktuell', hinweis: null });
  });

  it('im gesperrten Jahr wird nichts gemerkt', () => {
    const { jahre, abschluss } = gewinnjahrMitVorauszahlung(1_000_000);
    jahre.abschliessen(2025);
    expect(() => abschluss.rueckstellungUeberschreiben(2025, { kstCent: 1_200_000, solzCent: 0, gewstCent: 0 })).toThrow(JahrGesperrtFehler);
    expect(abschluss.steuerHerleitung(2025).ueberschrieben).toBeNull();
    expect(() => abschluss.rueckstellungZuruecksetzen(2025)).toThrow(JahrGesperrtFehler);
  });

  it('ältere Überschreibung ohne gemerkte Werte gilt weiter als aktuell', () => {
    const { db, abschluss } = gewinnjahrMitVorauszahlung(1_000_000);
    abschluss.rueckstellungUeberschreiben(2025, { kstCent: 1_200_000, solzCent: 66_000, gewstCent: 0 });
    db.prepare(`DELETE FROM einstellung WHERE schluessel = 'rueckstellung_ueberschrieben_2025'`).run();
    expect(abschluss.schrittStatus(2025, 'rueckstellung')).toMatchObject({ status: 'aktuell', hinweis: UEBERSCHRIEBEN_HINWEIS });
  });
});

describe('Rückstellung in abgeschlossenen Jahren und bis zum Standjahr', () => {
  it('abgeschlossenes Jahr: gebuchte Rückstellung bleibt aktuell, auch wenn sich die Parameter ändern', () => {
    const { db, jahre, abschluss } = gewinnjahrMitVorauszahlung(1_000_000);
    abschluss.ausfuehren(2025, 'rueckstellung');
    jahre.abschliessen(2025);
    schreibeEinstellungen(db, { hebesatzProzent: 500, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: 2024 });
    // Kein neu berechnetes Soll neben dem gültigen gebuchten Stand (die Vorschau zeigte sonst abweichende Zeilen).
    expect(abschluss.schrittStatus(2025, 'rueckstellung')).toMatchObject({ status: 'aktuell', hinweis: ABGESCHLOSSEN_HINWEIS, soll: [] });
    expect(abschluss.pruefungen(2025).map((p) => p.code)).not.toContain('SCHRITT_VERALTET');
  });

  it('abgeschlossenes Jahr ohne Rückstellungsbuchung: Schritt entfällt', () => {
    const { jahre, abschluss } = gewinnjahrMitVorauszahlung(1_000_000);
    jahre.abschliessen(2025);
    expect(abschluss.schrittStatus(2025, 'rueckstellung')).toMatchObject({ status: 'entfaellt', hinweis: ABGESCHLOSSEN_OHNE_HINWEIS, soll: [] });
  });

  it('Rückstellung, die bis zu einem späteren Standjahr gebucht wurde, gilt als aktuell und wird nicht neu erzeugt', () => {
    const { db, abschluss } = gewinnjahrMitVorauszahlung(1_000_000);
    abschluss.ausfuehren(2025, 'rueckstellung');
    schreibeEinstellungen(db, { hebesatzProzent: 400, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: 2025 });
    expect(abschluss.schrittStatus(2025, 'rueckstellung')).toMatchObject({ status: 'aktuell', hinweis: STANDJAHR_GEBUCHT_HINWEIS });
    // Neu erzeugen würde die maßgebliche Buchung löschen, und Überschreiben ist bis zum Standjahr gesperrt.
    expect(() => abschluss.ausfuehren(2025, 'rueckstellung')).toThrow(new ValidierungsFehler(STANDJAHR_GEBUCHT_HINWEIS));
    expect(() => abschluss.rueckstellungZuruecksetzen(2025)).toThrow(new ValidierungsFehler(STANDJAHR_GEBUCHT_HINWEIS));
    expect(abschluss.vorhandene(2025, 'rueckstellung')).toHaveLength(1);
  });
});
