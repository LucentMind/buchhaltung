import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/connect';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { abweichendeZeitraeume, leseUstvaEinstellung, markiereUebermittelt, nimmLetzteAbgabeZurueck, schreibeUstvaEinstellung, ustvaDetail, ustvaHilfe } from '../src/dienste/ustva';
import { testDb } from './helfer';

let db: Db;
let buchungen: Buchungen;
const JETZT = '2026-05-20T08:00:00.000Z';
const erloes = (datum: string, bruttoCent: number) =>
  buchungen.erstellen({ art: 'einfach', vorlageId: null, datum, text: 'Rechnung', richtung: 'einnahme', bruttoCent, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'UST19' });

beforeEach(() => {
  db = testDb();
  buchungen = new Buchungen(db, new Geschaeftsjahre(db));
});

describe('Einstellung', () => {
  it('speichert und liest je Jahr', () => {
    expect(leseUstvaEinstellung(db, 2026)).toBeNull();
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'monat', dauerfrist: true, svzCent: 12_300 }, JETZT);
    expect(leseUstvaEinstellung(db, 2026)).toEqual({ zeitraum: 'monat', dauerfrist: true, svzCent: 12_300 });
  });

  it('sperrt Zeitraum und Dauerfrist nach einer Abgabe, die Sondervorauszahlung bleibt änderbar', () => {
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'quartal', dauerfrist: false, svzCent: null }, JETZT);
    erloes('2026-02-01', 11_900);
    markiereUebermittelt(db, 2026, '41', { uebermitteltAm: '2026-04-08', notiz: '' }, '2026-05-20', JETZT);
    expect(() => schreibeUstvaEinstellung(db, 2026, { zeitraum: 'monat', dauerfrist: false, svzCent: null }, JETZT)).toThrow(/erst nach dem Zurücknehmen/);
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'quartal', dauerfrist: false, svzCent: 500 }, JETZT);
    expect(leseUstvaEinstellung(db, 2026)?.svzCent).toBe(500);
  });
});

describe('Zeitraum', () => {
  beforeEach(() => schreibeUstvaEinstellung(db, 2026, { zeitraum: 'monat', dauerfrist: false, svzCent: null }, JETZT));

  it('rechnet die Kennzahlen des Monats', () => {
    erloes('2026-03-05', 11_900);
    erloes('2026-04-05', 23_800);
    expect(ustvaHilfe(db, 2026, '03').kennzahlen).toEqual({ '81': 10_000, '83': 1_900 });
  });

  it('lehnt Zeiträume ab, die nicht zur Einstellung passen', () => {
    expect(() => ustvaHilfe(db, 2026, '41')).toThrow(/passt nicht/);
    expect(() => ustvaHilfe(db, 2025, '03')).toThrow(/keine Voranmeldungen eingerichtet/);
  });

  it('Status: laufend, offen, überfällig, übermittelt, abweichend', () => {
    erloes('2026-03-05', 11_900);
    expect(ustvaDetail(db, 2026, '05', '2026-05-20').status).toBe('laufend');
    expect(ustvaDetail(db, 2026, '04', '2026-05-08').status).toBe('offen');
    expect(ustvaDetail(db, 2026, '03', '2026-05-20')).toMatchObject({ status: 'ueberfaellig', faelligAm: '2026-04-10' });
    markiereUebermittelt(db, 2026, '03', { uebermitteltAm: '2026-04-09', notiz: 'TT-1' }, '2026-05-20', JETZT);
    const d = ustvaDetail(db, 2026, '03', '2026-05-20');
    expect(d.status).toBe('uebermittelt');
    expect(d.abgaben).toEqual([expect.objectContaining({ version: 1, uebermitteltAm: '2026-04-09', notiz: 'TT-1', kz83Cent: 1_900, kennzahlen: { '81': 10_000, '83': 1_900 } })]);
    erloes('2026-03-20', 11_900);
    const neu = ustvaDetail(db, 2026, '03', '2026-05-20');
    expect(neu.status).toBe('abweichend');
    expect(neu.abweichungen.map((a) => [a.kennzahl, a.uebermitteltCent, a.aktuellCent])).toEqual([['81', 10_000, 20_000], ['83', 1_900, 3_800]]);
    expect(abweichendeZeitraeume(db, 2026).map((a) => a.zeitraum)).toEqual(['03']);
  });

  it('Berichtigung als neue Version, Zurücknehmen löscht die höchste', () => {
    erloes('2026-03-05', 11_900);
    markiereUebermittelt(db, 2026, '03', { uebermitteltAm: '2026-04-09', notiz: '' }, '2026-05-20', JETZT);
    erloes('2026-03-20', 11_900);
    expect(markiereUebermittelt(db, 2026, '03', { uebermitteltAm: '2026-05-19', notiz: '' }, '2026-05-20', JETZT).version).toBe(2);
    expect(ustvaDetail(db, 2026, '03', '2026-05-20').status).toBe('uebermittelt');
    nimmLetzteAbgabeZurueck(db, 2026, '03');
    expect(ustvaDetail(db, 2026, '03', '2026-05-20').status).toBe('abweichend');
    nimmLetzteAbgabeZurueck(db, 2026, '03');
    expect(() => nimmLetzteAbgabeZurueck(db, 2026, '03')).toThrow(/nicht gefunden/);
  });

  it('markiert nur abgelaufene Zeiträume und kein Datum in der Zukunft', () => {
    expect(() => markiereUebermittelt(db, 2026, '05', { uebermitteltAm: '2026-05-20', notiz: '' }, '2026-05-20', JETZT)).toThrow(/endet am 31\.05\.2026/);
    expect(() => markiereUebermittelt(db, 2026, '04', { uebermitteltAm: '2026-05-21', notiz: '' }, '2026-05-20', JETZT)).toThrow(/Zukunft/);
  });

  it('Kz 39 nur im Dezember, mit Warnung bei abweichend gebuchter Sondervorauszahlung', () => {
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'monat', dauerfrist: true, svzCent: 12_300 }, JETZT);
    buchungen.erstellen({ art: 'einfach', vorlageId: null, datum: '2026-02-10', text: 'SVZ', richtung: 'ausgabe', bruttoCent: 10_000, finanzkonto: '1200', gegenkonto: '1781', steuerschluessel: 'KEIN' });
    const h = ustvaHilfe(db, 2026, '12');
    expect(h.kennzahlen['39']).toBe(12_300);
    expect(h.warnungen).toContain('Sondervorauszahlung gebucht 100,00 € (Konto 1781), festgesetzt 123,00 €');
    expect(ustvaHilfe(db, 2026, '11').kennzahlen['39']).toBeUndefined();
  });

  it('warnt im Dezember auch, wenn die Sondervorauszahlung gebucht, aber nicht eingetragen ist', () => {
    schreibeUstvaEinstellung(db, 2026, { zeitraum: 'monat', dauerfrist: true, svzCent: null }, JETZT);
    expect(ustvaHilfe(db, 2026, '12').warnungen.filter((w) => w.includes('Sondervorauszahlung'))).toEqual([]);
    buchungen.erstellen({ art: 'einfach', vorlageId: null, datum: '2026-02-10', text: 'SVZ', richtung: 'ausgabe', bruttoCent: 10_000, finanzkonto: '1200', gegenkonto: '1781', steuerschluessel: 'KEIN' });
    const h = ustvaHilfe(db, 2026, '12');
    expect(h.kennzahlen['39']).toBeUndefined();
    expect(h.warnungen).toContain('Sondervorauszahlung gebucht 100,00 € (Konto 1781), festgesetzt nicht eingetragen');
  });
});
