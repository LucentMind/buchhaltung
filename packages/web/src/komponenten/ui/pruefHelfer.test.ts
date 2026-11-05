import { describe, expect, it } from 'vitest';
import { betragFehler, datumFehler, laengeFehler } from './pruefHelfer';

describe('betragFehler', () => {
  it('verlangt standardmäßig einen Betrag größer als null', () => {
    expect(betragFehler('')).toBe('Betrag fehlt');
    expect(betragFehler('abc')).toBe('Betrag ungültig, z. B. 1.234,56');
    expect(betragFehler('0')).toBe('Betrag muss größer als null sein');
    expect(betragFehler('-5,00')).toBe('Betrag muss größer als null sein');
    expect(betragFehler('1.234,56')).toBeUndefined();
  });

  it('lässt auf Wunsch leere Felder, null und negative Beträge zu', () => {
    expect(betragFehler('  ', { pflicht: false })).toBeUndefined();
    expect(betragFehler('0', { min: 'null' })).toBeUndefined();
    expect(betragFehler('-1', { min: 'null' })).toBe('Betrag darf nicht negativ sein');
    expect(betragFehler('-1', { min: 'keine' })).toBeUndefined();
  });
});

describe('datumFehler', () => {
  it('unterscheidet fehlend und ungültig', () => {
    expect(datumFehler('')).toBe('Datum fehlt');
    expect(datumFehler('2026-02-30')).toBe('Ungültiges Datum');
    expect(datumFehler('2026-02-28')).toBeUndefined();
    expect(datumFehler('', { pflicht: false })).toBeUndefined();
  });
});

describe('laengeFehler', () => {
  it('meldet nur zu lange Texte', () => {
    expect(laengeFehler('abcd', 3)).toBe('Höchstens 3 Zeichen');
    expect(laengeFehler('abc', 3)).toBeUndefined();
  });
});
