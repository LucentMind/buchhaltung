import { describe, expect, it } from 'vitest';
import { berechneRechnung, minusAnteile, nettoAusBrutto, rundeCent, summeAnteile, verteileZahlung, zeilenBetrag, type PositionEingabe } from './rechnen';

const pos = (x: Partial<PositionEingabe>): PositionEingabe => ({
  artikelId: null, text: 'Leistung', mengeMilli: 1000, einheit: 'C62', preisCent: 130_000, steuersatz: 19, befreiungsgrund: '', erloeskonto: '8400', ...x,
});

describe('Rundung', () => {
  it('rundet kaufmännisch und symmetrisch', () => {
    expect(rundeCent(2.5)).toBe(3);
    expect(rundeCent(-2.5)).toBe(-3);
    expect(rundeCent(2.4999)).toBe(2);
  });
  it('Menge in Tausendsteln', () => {
    expect(zeilenBetrag(1500, 999)).toBe(1499); // 1,5 × 9,99 = 14,985 → 14,99
    expect(zeilenBetrag(2500, -1000)).toBe(-2500);
  });
  it('Netto aus Brutto', () => {
    expect(nettoAusBrutto(154_700, 19)).toBe(130_000);
    expect(nettoAusBrutto(999, 19)).toBe(839);
    expect(nettoAusBrutto(1000, 0)).toBe(1000);
  });
});

describe('berechneRechnung', () => {
  it('Papierkram R-00010: eine Position, 19 %', () => {
    const s = berechneRechnung([pos({})], 'netto');
    expect(s).toMatchObject({ nettoCent: 130_000, steuerCent: 24_700, bruttoCent: 154_700, rundungsdifferenzCent: 0 });
    expect(s.steuer).toEqual([{ satz: 19, nettoCent: 130_000, steuerCent: 24_700, befreiungsgrund: '' }]);
    expect(s.positionen[0]).toMatchObject({ pos: 1, nettoPreisCent: 130_000, nettoCent: 130_000, bruttoEingabeCent: null });
  });

  it('gemischte Sätze, Steuer je Satz auf die Nettosumme', () => {
    const s = berechneRechnung([pos({ preisCent: 333 }), pos({ preisCent: 333 }), pos({ preisCent: 1000, steuersatz: 7, erloeskonto: '8300' })], 'netto');
    expect(s.steuer).toEqual([
      { satz: 19, nettoCent: 666, steuerCent: 127, befreiungsgrund: '' },
      { satz: 7, nettoCent: 1000, steuerCent: 70, befreiungsgrund: '' },
    ]);
    expect(s.bruttoCent).toBe(666 + 127 + 1000 + 70);
  });

  it('Brutto-Preise: Netto je Position, Rundungsdifferenz sichtbar', () => {
    const s = berechneRechnung([pos({ preisCent: 999 }), pos({ preisCent: 999 }), pos({ preisCent: 999 })], 'brutto');
    expect(s.positionen.map((p) => p.nettoPreisCent)).toEqual([839, 839, 839]);
    expect(s.nettoCent).toBe(2517);
    expect(s.steuerCent).toBe(478);
    expect(s.bruttoCent).toBe(2995);
    expect(s.rundungsdifferenzCent).toBe(2997 - 2995);
  });

  it('0 % trägt den Befreiungsgrund', () => {
    const s = berechneRechnung([pos({ steuersatz: 0, befreiungsgrund: 'Steuerfrei nach § 4 Nr. 8 UStG', erloeskonto: '8100' })], 'netto');
    expect(s.steuer).toEqual([{ satz: 0, nettoCent: 130_000, steuerCent: 0, befreiungsgrund: 'Steuerfrei nach § 4 Nr. 8 UStG' }]);
  });

  it('leere Rechnung', () => {
    expect(berechneRechnung([], 'netto')).toMatchObject({ positionen: [], steuer: [], nettoCent: 0, steuerCent: 0, bruttoCent: 0 });
  });
});

describe('verteileZahlung', () => {
  const s = berechneRechnung([pos({ preisCent: 10_000 }), pos({ preisCent: 10_000, steuersatz: 7, erloeskonto: '8300' })], 'netto').steuer;
  const offen = s.map((z) => ({ satz: z.satz, nettoCent: z.nettoCent, steuerCent: z.steuerCent }));

  it('volle Zahlung = offene Anteile', () => {
    expect(verteileZahlung(s, offen, 22_600)).toEqual(offen);
  });

  it('Teilzahlung im Verhältnis der Bruttobeträge, Summe exakt', () => {
    const a = verteileZahlung(s, offen, 10_000);
    expect(summeAnteile(a)).toBe(10_000);
    expect(a).toEqual([
      { satz: 19, nettoCent: 4424, steuerCent: 841 },
      { satz: 7, nettoCent: 4425, steuerCent: 310 },
    ]);
    const rest = minusAnteile(offen, a);
    expect(verteileZahlung(s, rest, summeAnteile(rest))).toEqual(rest);
  });

  it('negativer Betrag (Storno einer Zahlung)', () => {
    const a = verteileZahlung(s, offen, -10_000);
    expect(summeAnteile(a)).toBe(-10_000);
    expect(a[0]).toEqual({ satz: 19, nettoCent: -4424, steuerCent: -841 });
  });
});
