import { pruefeAusgeglichen } from '@buchhaltung/shared';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { leseKlaerung } from '../src/dienste/klaerung';
import { leseProtokoll } from '../src/dienste/protokoll';
import { saldoBis } from '../src/dienste/salden';
import { anpassungsvorschlag, bucheAnpassung } from '../src/migration/anpassung';
import { leseArchiv, type RohZeile } from '../src/migration/excel';
import { berichtAlsMarkdown, importiereArchiv, zeilenMitSteuer } from '../src/migration/import';
import { testDb } from './helfer';

const FIXTURE = fileURLToPath(new URL('./fixtures/archiv-beispiel.xls', import.meta.url));
const zeilen = leseArchiv(FIXTURE);
const anzahl = (db: ReturnType<typeof testDb>, sql: string) => (db.prepare(sql).get() as { n: number }).n;

describe('importiereArchiv', () => {
  it('importiert 15 Buchungen, 17 EB-Werte und 4 Klärungsfälle', () => {
    const db = testDb();
    const b = importiereArchiv(db, zeilen);
    expect(b.buchungenJeJahr).toEqual({ '2021': 6, '2022': 6, '2023': 3 });
    expect(b.ebWerte).toBe(17);
    expect(b.klaerungen).toBe(4);
    expect(b.steuerSplits).toBe(2);
    expect(anzahl(db, 'SELECT COUNT(*) AS n FROM buchung')).toBe(15);
    expect(anzahl(db, `SELECT COUNT(*) AS n FROM buchung WHERE herkunft = 'migration'`)).toBe(15);
  });

  it('schließt 2021 und 2022 ab und lässt das letzte Archivjahr 2023 sowie 2024 offen', () => {
    const db = testDb();
    const b = importiereArchiv(db, zeilen);
    expect(b.abgeschlosseneJahre).toEqual([2021, 2022]);
    expect(b.offeneJahre).toEqual([2023, 2024]);
    expect(b.letztesArchivJahr).toBe(2023);
    expect(new Geschaeftsjahre(db).alle().map((j) => [j.jahr, j.status])).toEqual([
      [2021, 'abgeschlossen'], [2022, 'abgeschlossen'], [2023, 'offen'], [2024, 'offen'],
    ]);
    expect(leseProtokoll(db, 2022).map((p) => p.aktion)).toEqual(['migriert']);
    expect(leseProtokoll(db, 2023)).toEqual([]);
  });

  it('berechnet die Salden aus den Buchungen (Bank, Kasse, Stammkapital)', () => {
    const db = testDb();
    importiereArchiv(db, zeilen);
    expect(saldoBis(db, '1200', '2023-12-31')).toBe(2_281_050);
    expect(saldoBis(db, '1000', '2023-12-31')).toBe(50_000);
    expect(saldoBis(db, '0800', '2023-12-31')).toBe(-2_500_000);
    expect(saldoBis(db, '1200', '2021-12-31')).toBe(2_319_450);
  });

  it('EB-Abgleich zeigt Übereinstimmung bei Kasse und Abweichung bei Bank', () => {
    const db = testDb();
    const b = importiereArchiv(db, zeilen);
    const finde = (jahr: number, konto: string) => b.ebAbgleich.find((a) => a.abschlussJahr === jahr && a.konto === konto)!;
    expect(finde(2023, '1000')).toEqual({ abschlussJahr: 2023, konto: '1000', excelCent: 50_000, berechnetCent: 50_000, differenzCent: 0 });
    expect(finde(2023, '1200')).toEqual({ abschlussJahr: 2023, konto: '1200', excelCent: 2_276_050, berechnetCent: 2_281_050, differenzCent: 5_000 });
    expect(finde(2021, '1200').differenzCent).toBe(0);
    expect(finde(2022, '1200').differenzCent).toBe(0);
    expect(b.ebAbgleich.filter((a) => a.konto === '0800').every((a) => a.differenzCent === 0)).toBe(true);
  });

  it('repariert Daten und meldet Nebenspalten, Dubletten, fehlende Daten und negative Werte', () => {
    const db = testDb();
    const b = importiereArchiv(db, zeilen);
    expect(b.reparaturen).toEqual(expect.arrayContaining([
      'Zeile 10: negativer Betrag, Seiten vertauscht',
      'Zeile 19: Belegnummer 20220301 doppelt, als 20220301-2 übernommen',
      expect.stringContaining('Zeile 20: Datum 30.02.2022 ungültig, auf 2022-02-28 gesetzt'),
      'Zeile 22: kein Datum, auf 2022-12-31 gesetzt',
      'Zeile 36: negativer EB-Wert -549,50 € für Konto 0868, Vorzeichen als Haben gedeutet',
    ]));
    expect(b.hinweise).toEqual(expect.arrayContaining([
      expect.stringContaining('Zeile 9: Netto/USt in Nebenspalten (100,00 € / 19,00 €), brutto importiert'),
    ]));
    expect(b.hinweise.some((h) => /war nicht vorbelegt/.test(h))).toBe(false);
    expect(db.prepare(`SELECT belegnummer FROM buchung WHERE belegnummer LIKE '20220301%' ORDER BY belegnummer`).all())
      .toEqual([{ belegnummer: '20220301' }, { belegnummer: '20220301-2' }]);
  });

  it('Klärungsliste enthält Bankgebühren mit Vorschlag, Zeilen ohne Konten und den unbekannten Steuerschlüssel', () => {
    const db = testDb();
    importiereArchiv(db, zeilen);
    const offen = leseKlaerung(db, 'offen');
    expect(offen).toHaveLength(4);
    const finde = (ref: string) => offen.find((k) => k.quelleReferenz === ref)!;
    expect(finde('Zeile 40')).toMatchObject({ quelle: 'migration', datum: '2024-02-29', betragCent: 850, text: 'Bankgebühren', vorschlagKonto: '4970', vorschlagGegenkonto: '1200', vorschlagSteuerschluessel: 'KEIN' });
    expect(finde('Zeile 41')).toMatchObject({ betragCent: 30_000, text: 'Abschreibung Software', vorschlagKonto: null });
    expect(finde('Zeile 21')).toMatchObject({ datum: '2022-11-15', betragCent: 5000, hinweis: 'Unbekannter Steuerschlüssel VST99' });
  });

  it('verweigert Import in nicht leere Datenbank ohne ersetzen und ersetzt sonst', () => {
    const db = testDb();
    importiereArchiv(db, zeilen);
    expect(() => importiereArchiv(db, zeilen)).toThrow(/nicht leer/);
    const b = importiereArchiv(db, zeilen, { ersetzen: true });
    expect(b.klaerungen).toBe(4);
    expect(anzahl(db, 'SELECT COUNT(*) AS n FROM buchung')).toBe(15);
    expect(anzahl(db, 'SELECT COUNT(*) AS n FROM klaerung')).toBe(4);
    expect(anzahl(db, 'SELECT COUNT(*) AS n FROM migration_ebwert')).toBe(17);
  });

  it('prüft je Abschlussjahr, ob sich die EB-Werte ausgleichen, und nennt negative EB-Zeilen', () => {
    const db = testDb();
    const b = importiereArchiv(db, zeilen);
    expect(b.ebSummenJeJahr).toEqual({ '2021': 0, '2022': 0, '2023': 1_900 });
    const hinweis = b.hinweise.find((h) => /Abschluss 2023 nicht ausgeglichen/.test(h))!;
    expect(hinweis).toBe('EB-Werte Abschluss 2023 nicht ausgeglichen (Summe 19,00 €); Vorzeichen der EB-Zeilen 36 prüfen');
    expect(b.hinweise.filter((h) => /nicht ausgeglichen/.test(h))).toHaveLength(1);
    expect(berichtAlsMarkdown(b)).toContain('EB-Summen je Abschlussjahr');
  });

  it('hebt nach ersetzen laufende Entsperrungen des gemeinsamen Dienstes auf', () => {
    const db = testDb();
    const jahre = new Geschaeftsjahre(db);
    importiereArchiv(db, zeilen, { jahre });
    expect(jahre.istGesperrt(2022)).toBe(true);
    jahre.entsperren(2022, 'Korrektur nötig', 2022);
    expect(jahre.istGesperrt(2022)).toBe(false);
    importiereArchiv(db, zeilen, { ersetzen: true, jahre });
    expect(jahre.istGesperrt(2022)).toBe(true);
  });

  it('Bericht als Markdown enthält Kernzahlen', () => {
    const md = berichtAlsMarkdown(importiereArchiv(testDb(), zeilen));
    expect(md).toContain('# Importbericht');
    expect(md).toContain('| 2023 | 3 |');
    expect(md).toContain('| 2023 | 1200 | 22.760,50 € | 22.810,50 € | 50,00 € |');
    expect(md).toContain('Klärungsfälle: 4');
    expect(md).toContain('Offene Jahre: 2023, 2024');
  });
});

describe('anpassungsvorschlag', () => {
  it('schlägt je abweichendem Bilanzkonto eine Zeile vor, Gegenkonto 0868', () => {
    const db = testDb();
    importiereArchiv(db, zeilen);
    const v = anpassungsvorschlag(db)!;
    expect(v).toMatchObject({ abschlussJahr: 2023, datum: '2023-12-31', gegenkonto: '0868' });
    expect(v.positionen.map((p) => p.konto)).toEqual(['1200', '1576', '1776', '1790']);
    const pos = (k: string) => v.positionen.find((p) => p.konto === k);
    expect(pos('1200')).toEqual({ konto: '1200', name: 'Bank', ebCent: 2_276_050, berechnetCent: 2_281_050, differenzCent: -5_000 });
    expect(pos('1576')).toMatchObject({ ebCent: 0, berechnetCent: 5_700, differenzCent: -5_700 });
    expect(pos('1776')).toMatchObject({ ebCent: 0, berechnetCent: -3_800, differenzCent: 3_800 });
    expect(pos('1790')).toMatchObject({ ebCent: 1_900, berechnetCent: -1_900, differenzCent: 3_800 });
    const zeile = (k: string) => v.zeilen.find((z) => z.konto === k);
    expect(zeile('1200')).toMatchObject({ seite: 'haben', betragCent: 5_000 });
    expect(zeile('1576')).toMatchObject({ seite: 'haben', betragCent: 5_700 });
    expect(zeile('1776')).toMatchObject({ seite: 'soll', betragCent: 3_800 });
    expect(zeile('1790')).toMatchObject({ seite: 'soll', betragCent: 3_800 });
    expect(zeile('0868')).toMatchObject({ seite: 'soll', betragCent: 3_100 });
    expect(() => pruefeAusgeglichen(v.zeilen)).not.toThrow();
  });

  it('bucht den Vorschlag ins offene Jahr 2023 und setzt die Konten auf die EB-Werte', () => {
    const db = testDb();
    importiereArchiv(db, zeilen);
    const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
    expect(bucheAnpassung(db, buchungen)).toMatchObject({ jahr: 2023, datum: '2023-12-31', herkunft: 'migration', abschlussSchritt: 'anpassung' });
    expect(saldoBis(db, '1200', '2023-12-31')).toBe(2_276_050);
    expect(saldoBis(db, '1576', '2023-12-31')).toBe(0);
    expect(saldoBis(db, '1776', '2023-12-31')).toBe(0);
    expect(saldoBis(db, '1790', '2023-12-31')).toBe(1_900);
    expect(saldoBis(db, '0868', '2023-12-31')).toBe(3_100);
    expect(anpassungsvorschlag(db)).toBeNull();
    expect(() => bucheAnpassung(db, buchungen)).toThrow(/kein Anpassungsvorschlag/);
  });

  it('lässt sich nach einer Nachbuchung erneut buchen', () => {
    const db = testDb();
    importiereArchiv(db, zeilen);
    const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
    bucheAnpassung(db, buchungen);
    buchungen.erstellen({ art: 'einfach', vorlageId: null, datum: '2023-12-30', text: 'Nachbuchung', richtung: 'ausgabe', bruttoCent: 1000, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN' });
    const v = anpassungsvorschlag(db)!;
    expect(v.positionen).toHaveLength(1);
    expect(v.positionen[0]).toMatchObject({ konto: '1200', differenzCent: 1000 });
    expect(bucheAnpassung(db, buchungen)).toMatchObject({ jahr: 2023, abschlussSchritt: 'anpassung' });
    expect(anpassungsvorschlag(db)).toBeNull();
    expect(saldoBis(db, '1200', '2023-12-31')).toBe(2_276_050);
  });

  it('ignoriert das Abschluss-Sammelkonto 9990: es hält das Ergebnis bis zur Verwendung am 1.1.', () => {
    const db = testDb();
    importiereArchiv(db, zeilen);
    const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
    bucheAnpassung(db, buchungen);
    buchungen.erstellen({
      art: 'manuell', datum: '2023-12-31', text: 'Abschluss 2023: GuV-Konten auf Jahresfehlbetrag',
      zeilen: [
        { konto: '9990', seite: 'soll', betragCent: 2_050, steuerschluessel: null, erzeugtDurchSteuer: false },
        { konto: '4970', seite: 'haben', betragCent: 2_050, steuerschluessel: null, erzeugtDurchSteuer: false },
      ],
    });
    expect(saldoBis(db, '9990', '2023-12-31')).toBe(2_050);
    expect(anpassungsvorschlag(db)).toBeNull();
  });

  it('liefert null ohne EB-Werte', () => {
    expect(anpassungsvorschlag(testDb())).toBeNull();
  });
});

describe('zeilenMitSteuer', () => {
  it('Kauf: Sachkonto netto im Soll, Vorsteuer darunter, Bank brutto im Haben', () => {
    expect(zeilenMitSteuer('0490', '1200', 119_000, 'VST19')).toEqual({
      zeilen: [
        { konto: '0490', seite: 'soll', betragCent: 100_000, steuerschluessel: 'VST19', erzeugtDurchSteuer: false },
        { konto: '1576', seite: 'soll', betragCent: 19_000, steuerschluessel: null, erzeugtDurchSteuer: true },
        { konto: '1200', seite: 'haben', betragCent: 119_000, steuerschluessel: null, erzeugtDurchSteuer: false },
      ],
    });
  });

  it('Erlös: Bank brutto im Soll, Erlöskonto netto und Umsatzsteuer im Haben', () => {
    expect(zeilenMitSteuer('1200', '8400', 238_000, 'UST19')).toEqual({
      zeilen: [
        { konto: '1200', seite: 'soll', betragCent: 238_000, steuerschluessel: null, erzeugtDurchSteuer: false },
        { konto: '8400', seite: 'haben', betragCent: 200_000, steuerschluessel: 'UST19', erzeugtDurchSteuer: false },
        { konto: '1776', seite: 'haben', betragCent: 38_000, steuerschluessel: null, erzeugtDurchSteuer: true },
      ],
    });
  });

  it('Erstattung: Vorsteuer steht auf der Seite des Sachkontos (Haben)', () => {
    expect(zeilenMitSteuer('1200', '4957', 5_950, 'VST19')).toEqual({
      zeilen: [
        { konto: '1200', seite: 'soll', betragCent: 5_950, steuerschluessel: null, erzeugtDurchSteuer: false },
        { konto: '4957', seite: 'haben', betragCent: 5_000, steuerschluessel: 'VST19', erzeugtDurchSteuer: false },
        { konto: '1576', seite: 'haben', betragCent: 950, steuerschluessel: null, erzeugtDurchSteuer: true },
      ],
    });
  });

  it('leerer Code und KEIN ergeben zwei Zeilen brutto ohne Schlüssel', () => {
    const erwartet = {
      zeilen: [
        { konto: '4970', seite: 'soll', betragCent: 2_000, steuerschluessel: null, erzeugtDurchSteuer: false },
        { konto: '1200', seite: 'haben', betragCent: 2_000, steuerschluessel: null, erzeugtDurchSteuer: false },
      ],
    };
    expect(zeilenMitSteuer('4970', '1200', 2_000, '')).toEqual(erwartet);
    expect(zeilenMitSteuer('4970', '1200', 2_000, 'KEIN')).toEqual(erwartet);
  });

  it('FREI setzt den Schlüssel auf der Nicht-Finanzkonto-Zeile', () => {
    expect(zeilenMitSteuer('1200', '8200', 5000, 'FREI')).toEqual({
      zeilen: [
        { konto: '1200', seite: 'soll', betragCent: 5000, steuerschluessel: null, erzeugtDurchSteuer: false },
        { konto: '8200', seite: 'haben', betragCent: 5000, steuerschluessel: 'FREI', erzeugtDurchSteuer: false },
      ],
    });
  });

  it('unbekannter Code ergibt einen Fehler', () => {
    expect(zeilenMitSteuer('0490', '1200', 1000, 'XYZ')).toEqual({ fehler: 'Unbekannter Steuerschlüssel XYZ' });
  });

  it('Ist-Schlüssel der Rechnungsstellung werden nicht importiert', () => {
    expect(zeilenMitSteuer('1200', '8400', 11_900, 'UST19_NF')).toEqual({ fehler: 'Steuerschlüssel UST19_NF ist Rechnungen vorbehalten (Ist-Versteuerung)' });
  });

  it('Steuerschlüssel mit zwei Finanzkonten oder keinem ergibt einen Fehler', () => {
    const fehler = { fehler: 'Steuerschlüssel nur mit genau einem Finanzkonto (1000/1200/1360) möglich' };
    expect(zeilenMitSteuer('1200', '1000', 1000, 'VST19')).toEqual(fehler);
    expect(zeilenMitSteuer('0490', '4970', 1000, 'VST19')).toEqual(fehler);
  });

  it('Brutto 2 Cent mit VST19 ergibt keine Steuerzeile', () => {
    expect(zeilenMitSteuer('4970', '1200', 2, 'VST19')).toEqual({
      zeilen: [
        { konto: '4970', seite: 'soll', betragCent: 2, steuerschluessel: 'VST19', erzeugtDurchSteuer: false },
        { konto: '1200', seite: 'haben', betragCent: 2, steuerschluessel: null, erzeugtDurchSteuer: false },
      ],
    });
  });
});

describe('importiereArchiv mit Steuerschlüssel', () => {
  const roh = (zeile: number, sollkonto: string, habenkonto: string, betrag: string, datum: string, steuer: string, extra: Partial<RohZeile> = {}): RohZeile => ({
    zeile, betrag, sollkonto, habenkonto, belegnummer: '', datum, text: `Test ${zeile}`, nettoNebenspalte: null, ustNebenspalte: null, steuer, ...extra,
  });

  it('splittet Zeilen mit Schlüssel, zählt Splits und klärt unbekannte Codes', () => {
    const db = testDb();
    const b = importiereArchiv(db, [
      roh(5, '0490', '1200', '1.190,00', '04.12.2021', 'VST19'),
      roh(6, '1200', '8400', '2.380,00', '10.03.2025', 'UST19'),
      roh(7, '4970', '1200', '10,00', '11.03.2025', 'XYZ'),
    ]);
    expect(b.steuerSplits).toBe(2);
    expect(b.klaerungen).toBe(1);
    expect(b.buchungenJeJahr).toEqual({ '2021': 1, '2025': 1 });
    const zeilenVon = (jahr: number) => new Buchungen(db, new Geschaeftsjahre(db)).liste({ jahr }).flatMap((x) => x.zeilen.map((z) => [z.konto, z.seite, z.betragCent, z.steuerschluessel, z.erzeugtDurchSteuer]));
    expect(zeilenVon(2021)).toEqual([
      ['0490', 'soll', 100_000, 'VST19', false],
      ['1576', 'soll', 19_000, null, true],
      ['1200', 'haben', 119_000, null, false],
    ]);
    expect(zeilenVon(2025)).toEqual([
      ['1200', 'soll', 238_000, null, false],
      ['8400', 'haben', 200_000, 'UST19', false],
      ['1776', 'haben', 38_000, null, true],
    ]);
    const offen = leseKlaerung(db, 'offen');
    expect(offen).toHaveLength(1);
    expect(offen[0]).toMatchObject({ quelle: 'migration', quelleReferenz: 'Zeile 7', datum: '2025-03-11', betragCent: 1000, text: 'Test 7', hinweis: 'Unbekannter Steuerschlüssel XYZ' });
    expect(berichtAlsMarkdown(b)).toContain('Buchungen mit Steuer-Split: 2');
  });

  it('weist bei abweichender Nebenspalte auf das berechnete Netto hin und lässt den Nettohinweis bei Schlüssel weg', () => {
    const db = testDb();
    const b = importiereArchiv(db, [
      roh(5, '0490', '1200', '1.190,00', '04.12.2021', 'VST19', { nettoNebenspalte: 1100, ustNebenspalte: 90 }),
      roh(6, '0490', '1200', '1.190,00', '05.12.2021', 'VST19', { nettoNebenspalte: 1000, ustNebenspalte: 190 }),
      roh(7, '0490', '1200', '1.190,00', '06.12.2021', '', { nettoNebenspalte: 1000, ustNebenspalte: 190 }),
    ]);
    expect(b.hinweise.filter((h) => /Zeile 5:/.test(h))).toEqual(['Zeile 5: Netto laut Nebenspalte 1.100,00 € weicht vom berechneten Netto 1.000,00 € ab']);
    expect(b.hinweise.filter((h) => /Zeile 6:/.test(h))).toEqual([]);
    expect(b.hinweise.filter((h) => /Zeile 7:/.test(h))).toEqual([expect.stringContaining('Netto/USt in Nebenspalten')]);
  });
});
