import { describe, expect, it } from 'vitest';
import type { TaxonomieAuszug } from './typen';
import { bebuchteOberpositionen, xbrlWerte } from './index';

const mini: TaxonomieAuszug = {
  version: '6.9',
  datum: '2025-04-01',
  positionen: [
    { name: 'bs.ass', bezeichnung: 'Aktiva', teil: 'bilanz', oberposition: null, gewicht: 1, saldo: 'debit', periode: 'instant', kennzeichen: 'summenmuss' },
    { name: 'bs.ass.cash', bezeichnung: 'Kasse', teil: 'bilanz', oberposition: 'bs.ass', gewicht: 1, saldo: 'debit', periode: 'instant', kennzeichen: 'muss' },
    { name: 'bs.ass.bank', bezeichnung: 'Bank', teil: 'bilanz', oberposition: 'bs.ass', gewicht: 1, saldo: 'debit', periode: 'instant', kennzeichen: 'rechnerisch' },
    { name: 'bs.ass.other', bezeichnung: 'Sonst', teil: 'bilanz', oberposition: 'bs.ass', gewicht: 1, saldo: 'debit', periode: 'instant', kennzeichen: 'summenmuss' },
    { name: 'is.ni', bezeichnung: 'Ergebnis', teil: 'guv', oberposition: null, gewicht: 1, saldo: 'credit', periode: 'duration', kennzeichen: 'summenmuss' },
    { name: 'is.ni.sales', bezeichnung: 'Umsatz', teil: 'guv', oberposition: 'is.ni', gewicht: 1, saldo: 'credit', periode: 'duration', kennzeichen: 'muss' },
    { name: 'is.ni.cost', bezeichnung: 'Aufwand', teil: 'guv', oberposition: 'is.ni', gewicht: -1, saldo: 'debit', periode: 'duration', kennzeichen: 'muss' },
    { name: 'is.ni.tax', bezeichnung: 'Steuer', teil: 'guv', oberposition: 'is.ni', gewicht: -1, saldo: 'debit', periode: 'duration', kennzeichen: 'rechnerisch' },
  ],
};

describe('xbrlWerte', () => {
  it('summiert nach Saldo-Art und Gewicht und gibt Mussfelder als NIL aus', () => {
    const w = xbrlWerte(mini, [
      { position: 'bs.ass.bank', saldoCent: 4_000 },
      { position: 'bs.ass.bank', saldoCent: 1_000 },
      { position: 'is.ni.sales', saldoCent: -10_000 },
      { position: 'is.ni.cost', saldoCent: 3_000 },
    ]);
    expect(w.map((x) => [x.position.name, x.wertCent])).toEqual([
      ['bs.ass', 5_000],
      ['bs.ass.cash', null],
      ['bs.ass.bank', 5_000],
      ['bs.ass.other', 0],
      ['is.ni', 7_000],
      ['is.ni.sales', 10_000],
      ['is.ni.cost', 3_000],
    ]);
  });

  it('wirft bei unbekannter Position', () => {
    expect(() => xbrlWerte(mini, [{ position: 'gibt.es.nicht', saldoCent: 1 }])).toThrow(/gibt.es.nicht/);
  });
});

describe('bebuchteOberpositionen', () => {
  it('meldet direkt bebuchte Positionen, deren Unterpositionen Werte haben', () => {
    const auszug: TaxonomieAuszug = {
      ...mini,
      positionen: [
        ...mini.positionen,
        { name: 'bs.ass.bank.giro', bezeichnung: 'Giro', teil: 'bilanz', oberposition: 'bs.ass.bank', gewicht: 1, saldo: 'debit', periode: 'instant', kennzeichen: 'rechnerisch' },
        { name: 'bs.ass.bank.tages', bezeichnung: 'Tagesgeld', teil: 'bilanz', oberposition: 'bs.ass.bank', gewicht: 1, saldo: 'debit', periode: 'instant', kennzeichen: 'muss' },
      ],
    };
    // Nur die Oberposition bebucht: die Mussfeld-Unterposition wird als NIL ausgegeben, und eBilanz-Online rechnet die
    // Oberposition dann aus den Unterpositionen neu (0) und verwirft den direkten Betrag.
    expect(bebuchteOberpositionen(auszug, [{ position: 'bs.ass.bank', saldoCent: 4_000 }])).toEqual(['bs.ass.bank']);
    // Oberposition und Unterposition bebucht: Widerspruch zur Summenregel.
    expect(
      bebuchteOberpositionen(auszug, [
        { position: 'bs.ass.bank', saldoCent: 4_000 },
        { position: 'bs.ass.bank.giro', saldoCent: 1_000 },
      ]),
    ).toEqual(['bs.ass.bank']);
    // Summen aus Unterpositionen allein sind kein Konflikt (bs.ass hat keinen direkten Betrag).
    expect(bebuchteOberpositionen(auszug, [{ position: 'bs.ass.bank.giro', saldoCent: 1_000 }])).toEqual([]);
  });

  it('wertet ein Summenmussfeld mit 0 als Unterposition mit Wert', () => {
    // bs.ass direkt bebucht: bs.ass.other (summenmuss) wird mit 0 ausgegeben und widerspricht dem direkten Betrag.
    expect(bebuchteOberpositionen(mini, [{ position: 'bs.ass', saldoCent: 1 }])).toEqual(['bs.ass']);
  });

  it('lässt eine direkt bebuchte Oberposition zu, wenn keine Unterposition ausgegeben wird', () => {
    const auszug: TaxonomieAuszug = {
      ...mini,
      positionen: [
        ...mini.positionen,
        { name: 'bs.ass.bank.giro', bezeichnung: 'Giro', teil: 'bilanz', oberposition: 'bs.ass.bank', gewicht: 1, saldo: 'debit', periode: 'instant', kennzeichen: 'rechnerisch' },
      ],
    };
    expect(bebuchteOberpositionen(auszug, [{ position: 'bs.ass.bank', saldoCent: 4_000 }])).toEqual([]);
  });
});
