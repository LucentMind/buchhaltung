import { describe, expect, it } from 'vitest';
import { formatEuro, parseBetrag, steuerSplit } from './geld';

describe('parseBetrag', () => {
  it('liest deutsches Format mit Tausenderpunkt', () => {
    expect(parseBetrag('25.000,00')).toBe(2_500_000);
    expect(parseBetrag('1.319,00')).toBe(131_900);
  });
  it('liest Komma ohne Tausenderpunkt', () => {
    expect(parseBetrag('4,35')).toBe(435);
    expect(parseBetrag('-22,57')).toBe(-2257);
  });
  it('liest Float-Schreibweise mit Punkt', () => {
    expect(parseBetrag('1123.4')).toBe(112_340);
    expect(parseBetrag('10.15')).toBe(1015);
    expect(parseBetrag('374.47')).toBe(37_447);
  });
  it('liest x.yyy ohne Komma als Tausendergruppe (dokumentierte Heuristik)', () => {
    expect(parseBetrag('1.108')).toBe(110_800);
    expect(parseBetrag('1.000,00')).toBe(100_000);
  });
  it('liefert nie negative Null', () => {
    expect(Object.is(parseBetrag('-0,00'), 0)).toBe(true);
    expect(Object.is(parseBetrag(-0.004), 0)).toBe(true);
  });
  it('liest Zahlen', () => {
    expect(parseBetrag(25000.0)).toBe(2_500_000);
    expect(parseBetrag(1123.4)).toBe(112_340);
    expect(parseBetrag(-1234.21)).toBe(-123_421);
  });
  it('ignoriert Leerzeichen und Eurozeichen', () => {
    expect(parseBetrag(' 143,51 € ')).toBe(14_351);
  });
  it('wirft bei Unlesbarem', () => {
    expect(() => parseBetrag('abc')).toThrow(/Ungültiger Betrag/);
    expect(() => parseBetrag('')).toThrow(/Leerer Betrag/);
    expect(() => parseBetrag(Number.NaN)).toThrow(/Ungültiger Betrag/);
  });
});

describe('formatEuro', () => {
  it('formatiert mit Tausenderpunkt und zwei Nachkommastellen', () => {
    expect(formatEuro(2_500_000)).toBe('25.000,00 €');
    expect(formatEuro(435)).toBe('4,35 €');
    expect(formatEuro(5)).toBe('0,05 €');
    expect(formatEuro(0)).toBe('0,00 €');
    expect(formatEuro(-2257)).toBe('-22,57 €');
    expect(formatEuro(147_509_200)).toBe('1.475.092,00 €');
  });
});

describe('steuerSplit', () => {
  it('trennt 19 % aus Brutto, Summe bleibt Brutto', () => {
    expect(steuerSplit(14_351, 19)).toEqual({ nettoCent: 12_060, steuerCent: 2291 });
    expect(steuerSplit(14_161, 19)).toEqual({ nettoCent: 11_900, steuerCent: 2261 });
  });
  it('trennt 7 %', () => {
    expect(steuerSplit(10_700, 7)).toEqual({ nettoCent: 10_000, steuerCent: 700 });
  });
  it('gibt bei 0 % alles als Netto zurück', () => {
    expect(steuerSplit(999, 0)).toEqual({ nettoCent: 999, steuerCent: 0 });
  });
  it('bleibt bei Kleinstbeträgen konsistent', () => {
    const { nettoCent, steuerCent } = steuerSplit(1, 19);
    expect(nettoCent + steuerCent).toBe(1);
  });
  it('rundet kaufmännisch bei halben Cent', () => {
    expect(steuerSplit(3, 20)).toEqual({ nettoCent: 3, steuerCent: 0 });
    expect(steuerSplit(5, 100)).toEqual({ nettoCent: 3, steuerCent: 2 });
  });
  it('wirft bei negativem Brutto', () => {
    expect(() => steuerSplit(-1, 19)).toThrow(/Brutto/);
  });
});
