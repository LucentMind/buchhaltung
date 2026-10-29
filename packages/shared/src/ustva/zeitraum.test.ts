import { describe, expect, it } from 'vitest';
import { svzVorschlag, svzWirksam, ustvaZeitraeume, ustvaZeitraumVorschlag, zeitraumGrenzen, zeitraumKurz, zeitraumName } from './zeitraum';

describe('Zeiträume', () => {
  it('liefert Monate, Quartale oder nichts', () => {
    expect(ustvaZeitraeume('monat')).toHaveLength(12);
    expect(ustvaZeitraeume('monat')[0]).toBe('01');
    expect(ustvaZeitraeume('quartal')).toEqual(['41', '42', '43', '44']);
    expect(ustvaZeitraeume('keine')).toEqual([]);
  });

  it('rechnet Grenzen und Namen', () => {
    expect(zeitraumGrenzen(2026, '02')).toEqual({ von: '2026-02-01', bis: '2026-02-28' });
    expect(zeitraumGrenzen(2028, '02').bis).toBe('2028-02-29');
    expect(zeitraumGrenzen(2026, '41')).toEqual({ von: '2026-01-01', bis: '2026-03-31' });
    expect(zeitraumGrenzen(2026, '44')).toEqual({ von: '2026-10-01', bis: '2026-12-31' });
    expect(zeitraumName('03')).toBe('März');
    expect(zeitraumName('42')).toBe('2. Quartal');
    expect(zeitraumKurz(2026, '03')).toBe('03/2026');
    expect(zeitraumKurz(2026, '42')).toBe('Q2/2026');
  });
});

describe('ustvaZeitraumVorschlag', () => {
  it('Schwellen ab 2025: 2.000 € und 9.000 €', () => {
    expect(ustvaZeitraumVorschlag(2026, 200_000).art).toBe('keine');
    expect(ustvaZeitraumVorschlag(2026, 200_001).art).toBe('quartal');
    expect(ustvaZeitraumVorschlag(2026, 900_000).art).toBe('quartal');
    expect(ustvaZeitraumVorschlag(2026, 900_001).art).toBe('monat');
    expect(ustvaZeitraumVorschlag(2026, -50_000).art).toBe('keine');
  });

  it('Schwellen bis 2024: 1.000 € und 7.500 €', () => {
    expect(ustvaZeitraumVorschlag(2024, 150_000).art).toBe('quartal');
    expect(ustvaZeitraumVorschlag(2024, 800_000).art).toBe('monat');
  });

  it('ohne Vorjahr vierteljährlich mit Hinweis, sonst mit der Vorjahressteuer in der Begründung', () => {
    expect(ustvaZeitraumVorschlag(2026, null)).toEqual({ art: 'quartal', begruendung: 'Kein Vorjahr: das Finanzamt legt den Zeitraum fest.' });
    expect(ustvaZeitraumVorschlag(2026, 49_000).begruendung).toContain('490,00 €');
  });
});

describe('Sondervorauszahlung', () => {
  it('1/11 auf Cent gerundet, nie negativ', () => {
    expect(svzVorschlag(1_100_000)).toBe(100_000);
    expect(svzVorschlag(100)).toBe(9);
    expect(svzVorschlag(-5_000)).toBe(0);
  });

  it('wirkt nur bei monatlicher Abgabe mit Dauerfristverlängerung', () => {
    expect(svzWirksam({ zeitraum: 'monat', dauerfrist: true, svzCent: 12_300 })).toBe(12_300);
    expect(svzWirksam({ zeitraum: 'monat', dauerfrist: false, svzCent: 12_300 })).toBe(0);
    expect(svzWirksam({ zeitraum: 'quartal', dauerfrist: true, svzCent: 12_300 })).toBe(0);
    expect(svzWirksam({ zeitraum: 'monat', dauerfrist: true, svzCent: null })).toBe(0);
    expect(svzWirksam(null)).toBe(0);
  });
});
