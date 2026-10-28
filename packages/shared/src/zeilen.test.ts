import { describe, expect, it } from 'vitest';
import { BuchungNichtAusgeglichenFehler, ZeilenFehler, erzeugeZeilen, pruefeAusgeglichen, summeSeite } from './zeilen';

describe('erzeugeZeilen', () => {
  it('Ausgabe mit Vorsteuer: Netto und Steuer im Soll, Brutto im Haben auf dem Finanzkonto', () => {
    const zeilen = erzeugeZeilen({ richtung: 'ausgabe', bruttoCent: 14_351, finanzkonto: '1200', gegenkonto: '0027', steuerschluessel: 'VST19' });
    expect(zeilen).toEqual([
      { konto: '0027', seite: 'soll', betragCent: 12_060, steuerschluessel: 'VST19', erzeugtDurchSteuer: false },
      { konto: '1576', seite: 'soll', betragCent: 2291, steuerschluessel: null, erzeugtDurchSteuer: true },
      { konto: '1200', seite: 'haben', betragCent: 14_351, steuerschluessel: null, erzeugtDurchSteuer: false },
    ]);
  });
  it('Einnahme mit Umsatzsteuer: Brutto im Soll auf Bank, Netto und Steuer im Haben', () => {
    const zeilen = erzeugeZeilen({ richtung: 'einnahme', bruttoCent: 119_000, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'UST19' });
    expect(zeilen).toEqual([
      { konto: '8400', seite: 'haben', betragCent: 100_000, steuerschluessel: 'UST19', erzeugtDurchSteuer: false },
      { konto: '1776', seite: 'haben', betragCent: 19_000, steuerschluessel: null, erzeugtDurchSteuer: true },
      { konto: '1200', seite: 'soll', betragCent: 119_000, steuerschluessel: null, erzeugtDurchSteuer: false },
    ]);
  });
  it('ohne Steuer entstehen genau zwei Zeilen', () => {
    const zeilen = erzeugeZeilen({ richtung: 'ausgabe', bruttoCent: 3490, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN' });
    expect(zeilen).toHaveLength(2);
    expect(zeilen[0]).toMatchObject({ konto: '4970', seite: 'soll', betragCent: 3490 });
    expect(zeilen[1]).toMatchObject({ konto: '1200', seite: 'haben', betragCent: 3490 });
    expect(zeilen[0]?.betragCent).toBe(3490);
    expect(zeilen[1]?.betragCent).toBe(3490);
    expect(() => pruefeAusgeglichen(zeilen)).not.toThrow();
  });
  it('erzeugt keine Steuerzeile, wenn der Steueranteil null Cent ist', () => {
    const zeilen = erzeugeZeilen({ richtung: 'ausgabe', bruttoCent: 2, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'VST19' });
    expect(zeilen).toHaveLength(2);
  });
  it('erzeugte Zeilen sind immer ausgeglichen', () => {
    const faelle = [
      { richtung: 'ausgabe', gegenkonto: '4970' },
      { richtung: 'einnahme', gegenkonto: '8400' },
    ] as const;
    for (const { richtung, gegenkonto } of faelle) {
      for (const steuerschluessel of ['VST19', 'VST7', 'UST19', 'UST7', 'FREI', 'KEIN'] as const) {
        for (const brutto of [1, 2, 3, 99, 100, 101, 14_351, 999_999]) {
          const zeilen = erzeugeZeilen({ richtung, bruttoCent: brutto, finanzkonto: '1200', gegenkonto, steuerschluessel });
          expect(() => pruefeAusgeglichen(zeilen)).not.toThrow();
        }
      }
    }
  });
});

describe('erzeugeZeilen mit Reverse Charge, Erwerb und Entgelt', () => {
  const z = (konto: string, seite: 'soll' | 'haben', betragCent: number, steuerschluessel: string | null = null, erzeugtDurchSteuer = false) => ({ konto, seite, betragCent, steuerschluessel, erzeugtDurchSteuer });

  it('RC19_DRITT: voller Betrag aufs Gegenkonto, Vorsteuer und Umsatzsteuer § 13b zusätzlich', () => {
    expect(erzeugeZeilen({ richtung: 'ausgabe', bruttoCent: 37_400, finanzkonto: '1200', gegenkonto: '4945', steuerschluessel: 'RC19_DRITT' })).toEqual([
      z('4945', 'soll', 37_400, 'RC19_DRITT'), z('1577', 'soll', 7106, null, true), z('1787', 'haben', 7106, null, true), z('1200', 'haben', 37_400),
    ]);
  });

  it('RC19_DRITT mit Auslandseinsatzentgelt: Entgelt auf 4970, Steuer nur vom Rest', () => {
    expect(erzeugeZeilen({ richtung: 'ausgabe', bruttoCent: 1827, entgeltCent: 27, finanzkonto: '1200', gegenkonto: '4806', steuerschluessel: 'RC19_DRITT' })).toEqual([
      z('4806', 'soll', 1800, 'RC19_DRITT'), z('1577', 'soll', 342, null, true), z('1787', 'haben', 342, null, true), z('4970', 'soll', 27), z('1200', 'haben', 1827),
    ]);
  });

  it('IGE19 und RC19_EU bebuchen ihre Kontenpaare', () => {
    expect(erzeugeZeilen({ richtung: 'ausgabe', bruttoCent: 10_490, finanzkonto: '1200', gegenkonto: '4855', steuerschluessel: 'IGE19' })).toEqual([
      z('4855', 'soll', 10_490, 'IGE19'), z('1574', 'soll', 1993, null, true), z('1774', 'haben', 1993, null, true), z('1200', 'haben', 10_490),
    ]);
    expect(erzeugeZeilen({ richtung: 'ausgabe', bruttoCent: 41_270, finanzkonto: '1200', gegenkonto: '4806', steuerschluessel: 'RC19_EU' }).map((x) => [x.konto, x.betragCent])).toEqual([
      ['4806', 41_270], ['1577', 7841], ['1787', 7841], ['1200', 41_270],
    ]);
  });

  it('VST19 mit Entgelt: Vorsteuer nur aus dem Betrag ohne Entgelt', () => {
    expect(erzeugeZeilen({ richtung: 'ausgabe', bruttoCent: 12_461, entgeltCent: 561, finanzkonto: '1200', gegenkonto: '4945', steuerschluessel: 'VST19' })).toEqual([
      z('4945', 'soll', 10_000, 'VST19'), z('1576', 'soll', 1900, null, true), z('4970', 'soll', 561), z('1200', 'haben', 12_461),
    ]);
  });

  it('lehnt Reverse Charge bei Einnahmen und unpassende Entgelte ab', () => {
    expect(() => erzeugeZeilen({ richtung: 'einnahme', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'RC19_EU' })).toThrow(ZeilenFehler);
    expect(() => erzeugeZeilen({ richtung: 'ausgabe', bruttoCent: 100, entgeltCent: 100, finanzkonto: '1200', gegenkonto: '4806', steuerschluessel: 'KEIN' })).toThrow(ZeilenFehler);
    expect(() => erzeugeZeilen({ richtung: 'einnahme', bruttoCent: 100, entgeltCent: 1, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'KEIN' })).toThrow(ZeilenFehler);
  });
});

describe('pruefeAusgeglichen', () => {
  it('wirft mit Summen bei Ungleichgewicht', () => {
    const zeilen = [
      { konto: '4970', seite: 'soll' as const, betragCent: 100 },
      { konto: '1200', seite: 'haben' as const, betragCent: 90 },
    ];
    expect(summeSeite(zeilen, 'soll')).toBe(100);
    expect(summeSeite(zeilen, 'haben')).toBe(90);
    expect(() => pruefeAusgeglichen(zeilen)).toThrow(BuchungNichtAusgeglichenFehler);
    try {
      pruefeAusgeglichen(zeilen);
    } catch (e) {
      expect((e as BuchungNichtAusgeglichenFehler).sollCent).toBe(100);
      expect((e as BuchungNichtAusgeglichenFehler).habenCent).toBe(90);
    }
  });
  it('akzeptiert Posten ohne konto', () => {
    expect(() =>
      pruefeAusgeglichen([
        { seite: 'soll', betragCent: 5 },
        { seite: 'haben', betragCent: 5 },
      ]),
    ).not.toThrow();
  });
  it('wirft bei weniger als zwei Zeilen', () => {
    expect(() => pruefeAusgeglichen([{ konto: '1200', seite: 'soll', betragCent: 1 }])).toThrow(/mindestens zwei Zeilen/);
  });
});

describe('Reverse Charge Rundung', () => {
  it('bucht § 13b-Leistung über 1577/1787 und rundet kaufmännisch', () => {
    const zeilen = erzeugeZeilen({ richtung: 'ausgabe', bruttoCent: 1_234, finanzkonto: '1200', gegenkonto: '4806', steuerschluessel: 'RC19_EU' });
    expect(zeilen.map((z) => [z.konto, z.seite, z.betragCent])).toEqual([
      ['4806', 'soll', 1_234],
      ['1577', 'soll', 234],
      ['1787', 'haben', 234],
      ['1200', 'haben', 1_234],
    ]);
  });
});
