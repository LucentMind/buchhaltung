import { summeSeite } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { ausbuchungsZeilen, forderungsZeilen, umbuchungsZeilen, zahlungsZeilen } from '../src/dienste/rechnung/buchungszeilen';

const steuer19 = [{ satz: 19 as const, nettoCent: 130_000, steuerCent: 24_700, befreiungsgrund: '' }];
const pos19 = [{ erloeskonto: '8400', steuersatz: 19 as const, nettoCent: 130_000 }];

describe('forderungsZeilen', () => {
  it('Ist: Schlüssel UST19_NF, Steuer auf 1766', () => {
    expect(forderungsZeilen({ positionen: pos19, steuer: steuer19, bruttoCent: 154_700, versteuerung: 'ist', gegen: false })).toEqual([
      { konto: '1400', seite: 'soll', betragCent: 154_700, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '8400', seite: 'haben', betragCent: 130_000, steuerschluessel: 'UST19_NF', erzeugtDurchSteuer: false },
      { konto: '1766', seite: 'haben', betragCent: 24_700, steuerschluessel: null, erzeugtDurchSteuer: true },
    ]);
  });

  it('Soll, Gegenrichtung (Korrektur), mehrere Erlöskonten und 0 %', () => {
    const z = forderungsZeilen({
      positionen: [{ erloeskonto: '8400', steuersatz: 19, nettoCent: 1000 }, { erloeskonto: '8401', steuersatz: 19, nettoCent: 500 }, { erloeskonto: '8100', steuersatz: 0, nettoCent: 200 }],
      steuer: [{ satz: 19, nettoCent: 1500, steuerCent: 285, befreiungsgrund: '' }, { satz: 0, nettoCent: 200, steuerCent: 0, befreiungsgrund: 'x' }],
      bruttoCent: 1985, versteuerung: 'soll', gegen: true,
    });
    expect(z).toEqual([
      { konto: '1400', seite: 'haben', betragCent: 1985, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '8400', seite: 'soll', betragCent: 1000, steuerschluessel: 'UST19', erzeugtDurchSteuer: false },
      { konto: '8401', seite: 'soll', betragCent: 500, steuerschluessel: 'UST19', erzeugtDurchSteuer: false },
      { konto: '1776', seite: 'soll', betragCent: 285, steuerschluessel: null, erzeugtDurchSteuer: true },
      { konto: '8100', seite: 'soll', betragCent: 200, steuerschluessel: 'FREI', erzeugtDurchSteuer: false },
    ]);
    expect(summeSeite(z, 'soll')).toBe(summeSeite(z, 'haben'));
  });

  it('negative Summe eines Erlöskontos dreht die Seite', () => {
    const z = forderungsZeilen({ positionen: [{ erloeskonto: '8400', steuersatz: 19, nettoCent: 1000 }, { erloeskonto: '8736', steuersatz: 19, nettoCent: -100 }], steuer: [{ satz: 19, nettoCent: 900, steuerCent: 171, befreiungsgrund: '' }], bruttoCent: 1071, versteuerung: 'soll', gegen: false });
    expect(z.find((x) => x.konto === '8736')).toEqual({ konto: '8736', seite: 'soll', betragCent: 100, steuerschluessel: 'UST19', erzeugtDurchSteuer: false });
    expect(summeSeite(z, 'soll')).toBe(summeSeite(z, 'haben'));
  });
});

describe('zahlungsZeilen', () => {
  it('Eingang mit Ist-Umbuchung', () => {
    expect(zahlungsZeilen({ finanzkonto: '1200', betragCent: 154_700, umbuchung: [{ satz: 19, nettoCent: 130_000, steuerCent: 24_700 }] })).toEqual([
      { konto: '1200', seite: 'soll', betragCent: 154_700, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1400', seite: 'haben', betragCent: 154_700, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1766', seite: 'soll', betragCent: 24_700, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1776', seite: 'haben', betragCent: 24_700, steuerschluessel: null, erzeugtDurchSteuer: false },
    ]);
  });
  it('Ausgang (Erstattung) ohne Umbuchung', () => {
    expect(zahlungsZeilen({ finanzkonto: '1200', betragCent: -500, umbuchung: null })).toEqual([
      { konto: '1400', seite: 'soll', betragCent: 500, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1200', seite: 'haben', betragCent: 500, steuerschluessel: null, erzeugtDurchSteuer: false },
    ]);
  });
  it('negative Umbuchung dreht 1761/1771', () => {
    expect(umbuchungsZeilen([{ satz: 7, nettoCent: -100, steuerCent: -7 }])).toEqual([
      { konto: '1771', seite: 'soll', betragCent: 7, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1761', seite: 'haben', betragCent: 7, steuerschluessel: null, erzeugtDurchSteuer: false },
    ]);
  });
});

describe('ausbuchungsZeilen', () => {
  const anteile = [{ satz: 19 as const, nettoCent: 400, steuerCent: 76 }];
  it('Ist: 2406 ohne Schlüssel, 1766 aufgelöst', () => {
    expect(ausbuchungsZeilen({ anteile, versteuerung: 'ist' })).toEqual([
      { konto: '2406', seite: 'soll', betragCent: 400, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1766', seite: 'soll', betragCent: 76, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1400', seite: 'haben', betragCent: 476, steuerschluessel: null, erzeugtDurchSteuer: false },
    ]);
  });
  it('Soll: 2406 mit UST19, Steuer auf 1776 berichtigt', () => {
    expect(ausbuchungsZeilen({ anteile, versteuerung: 'soll' })).toEqual([
      { konto: '2406', seite: 'soll', betragCent: 400, steuerschluessel: 'UST19', erzeugtDurchSteuer: false },
      { konto: '1776', seite: 'soll', betragCent: 76, steuerschluessel: null, erzeugtDurchSteuer: true },
      { konto: '1400', seite: 'haben', betragCent: 476, steuerschluessel: null, erzeugtDurchSteuer: false },
    ]);
  });
});
