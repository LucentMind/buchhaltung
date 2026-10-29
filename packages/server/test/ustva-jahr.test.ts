import type { UstvaZeitraum } from '@buchhaltung/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/connect';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { markiereUebermittelt, schreibeUstvaEinstellung } from '../src/dienste/ustva';
import { ustvaJahresuebersicht, vorauszahlungssoll } from '../src/dienste/ustvaJahr';
import { testDb } from './helfer';

let db: Db;
let jahre: Geschaeftsjahre;
let buchungen: Buchungen;
const JETZT = '2027-01-20T08:00:00.000Z';
const buche = (datum: string, bruttoCent: number, gegenkonto: string, richtung: 'ausgabe' | 'einnahme', steuerschluessel: 'UST19' | 'KEIN') =>
  buchungen.erstellen({ art: 'einfach', vorlageId: null, datum, text: 'x', richtung, bruttoCent, finanzkonto: '1200', gegenkonto, steuerschluessel });
const quartale = (heute: string) => {
  for (const [z, am] of [['41', '2026-04-10'], ['42', '2026-07-10'], ['43', '2026-10-10'], ['44', '2027-01-10']] as const) {
    markiereUebermittelt(db, 2026, z, { uebermitteltAm: am, notiz: '' }, heute, JETZT);
  }
};

beforeEach(() => {
  db = testDb();
  jahre = new Geschaeftsjahre(db);
  buchungen = new Buchungen(db, jahre);
});

describe('Vorauszahlungssoll', () => {
  it('ohne Einrichtung aus 1780 und 1781', () => {
    buche('2026-02-10', 5_000, '1780', 'ausgabe', 'KEIN');
    buche('2026-02-11', 1_000, '1781', 'ausgabe', 'KEIN');
    expect(vorauszahlungssoll(db, 2026)).toMatchObject({ cent: 6_000, quelle: 'konten', warnung: null });
  });

  it('aus den übermittelten Voranmeldungen', () => {
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'quartal', dauerfrist: false, svzCent: null }, JETZT);
    buche('2026-02-01', 11_900, '8400', 'einnahme', 'UST19');
    buche('2026-05-01', 23_800, '8400', 'einnahme', 'UST19');
    quartale('2027-01-20');
    const s = vorauszahlungssoll(db, 2026);
    expect(s).toMatchObject({ cent: 5_700, quelle: 'ustva', warnung: null });
    expect(s.herleitung).toMatch(/Summe Kz 83 der übermittelten Voranmeldungen 57,00 €/);
  });

  it('monatlich mit Dauerfrist: die Sondervorauszahlung zählt zum Soll', () => {
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'monat', dauerfrist: true, svzCent: 1_000 }, JETZT);
    buche('2026-12-01', 11_900, '8400', 'einnahme', 'UST19');
    for (let m = 1; m <= 12; m++) markiereUebermittelt(db, 2026, String(m).padStart(2, '0') as UstvaZeitraum, { uebermitteltAm: '2027-01-15', notiz: '' }, '2027-02-20', JETZT);
    // Dezember: 19,00 − 10,00 Sondervorauszahlung = 9,00; Soll = 9,00 + 10,00
    expect(vorauszahlungssoll(db, 2026).cent).toBe(1_900);
  });

  it('fehlende Zeiträume: Rückfall auf die Konten mit Warnung', () => {
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'quartal', dauerfrist: false, svzCent: null }, JETZT);
    buche('2026-04-08', 1_900, '1780', 'ausgabe', 'KEIN');
    markiereUebermittelt(db, 2026, '41', { uebermitteltAm: '2026-04-08', notiz: '' }, '2027-01-20', JETZT);
    const s = vorauszahlungssoll(db, 2026);
    expect(s).toMatchObject({ cent: 1_900, quelle: 'konten' });
    expect(s.warnung).toBe('Voranmeldungen Q2/2026, Q3/2026, Q4/2026 nicht als übermittelt markiert; Vorauszahlungen aus den Konten 1780/1781');
  });
});

describe('Jahresübersicht', () => {
  it('nicht eingerichtet: Vorgabe aus dem Vorschlag, keine Zeiträume', () => {
    buche('2025-06-01', 11_900, '8400', 'einnahme', 'UST19');
    jahre.sicherstellen(2026);
    expect(ustvaJahresuebersicht(db, 2026, '2026-05-20')).toMatchObject({
      einstellung: null, vorjahresSteuerCent: 1_900, vorschlag: { art: 'keine' }, vorgabe: { zeitraum: 'keine', dauerfrist: false, svzCent: null }, zeitraeume: [], abgleich: null, warnungen: [],
    });
  });

  it('Vorgabe aus dem Vorjahr ohne Sondervorauszahlung; Vorschlag 1/11 aus dem Vorjahressoll', () => {
    schreibeUstvaEinstellung(db, 2025, { zeitraum: 'monat', dauerfrist: true, svzCent: 500 }, JETZT);
    buche('2025-03-01', 1_100, '1780', 'ausgabe', 'KEIN');
    jahre.sicherstellen(2026);
    const u = ustvaJahresuebersicht(db, 2026, '2026-01-20');
    expect(u.vorgabe).toEqual({ zeitraum: 'monat', dauerfrist: true, svzCent: null });
    expect(u.svzVorschlagCent).toBe(100);
  });

  it('Zeiträume mit Status und Abgleich, solange Zeiträume fehlen', () => {
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'quartal', dauerfrist: false, svzCent: null }, JETZT);
    buche('2026-02-01', 11_900, '8400', 'einnahme', 'UST19');
    markiereUebermittelt(db, 2026, '41', { uebermitteltAm: '2026-04-09', notiz: '' }, '2026-05-20', JETZT);
    buche('2026-04-09', 1_900, '1780', 'ausgabe', 'KEIN');
    const u = ustvaJahresuebersicht(db, 2026, '2026-05-20');
    expect(u.zeitraeume.map((z) => [z.zeitraum, z.status, z.kz83Cent, z.faelligAm])).toEqual([
      ['41', 'uebermittelt', 1_900, '2026-04-10'], ['42', 'laufend', 0, '2026-07-10'], ['43', 'laufend', 0, '2026-10-12'], ['44', 'laufend', 0, '2027-01-11'],
    ]);
    expect(u.abgleich).toMatchObject({ fehlend: ['42', '43', '44'], kennzahlen: [], vorauszahlungssollQuelle: 'konten', gezahltCent: 1_900, altbestand1790Cent: 0 });
  });

  it('Abgleich: Summe der Voranmeldungen gegen Jahreswerte und offener Betrag zum 31.12.', () => {
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'quartal', dauerfrist: false, svzCent: null }, JETZT);
    buche('2026-02-01', 11_900, '8400', 'einnahme', 'UST19');
    buche('2026-11-01', 11_900, '8400', 'einnahme', 'UST19');
    quartale('2027-01-20');
    buche('2026-04-09', 1_900, '1780', 'ausgabe', 'KEIN');
    buche('2026-12-20', 11_900, '8400', 'einnahme', 'UST19');
    const u = ustvaJahresuebersicht(db, 2026, '2027-01-20');
    expect(u.abgleich).toMatchObject({ fehlend: [], vorauszahlungssollCent: 3_800, vorauszahlungssollQuelle: 'ustva', gezahltCent: 1_900, offenCent: 1_900 });
    expect(u.abgleich?.kennzahlen.map((k) => [k.kennzahl, k.uebermitteltCent, k.jahrCent])).toEqual([['81', 20_000, 30_000], ['83', 3_800, 5_700]]);
    expect(u.zeitraeume.find((z) => z.zeitraum === '44')?.status).toBe('abweichend');
  });

  it('warnt, wenn die Einstellung vom Vorschlag abweicht', () => {
    buche('2025-06-01', 11_900, '8400', 'einnahme', 'UST19');
    jahre.sicherstellen(2026);
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'monat', dauerfrist: false, svzCent: null }, JETZT);
    expect(ustvaJahresuebersicht(db, 2026, '2026-05-20').warnungen[0]).toMatch(/„keine \(befreit\)“ zu erwarten/);
  });
});
