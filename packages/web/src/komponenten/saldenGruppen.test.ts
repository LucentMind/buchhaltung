import { describe, expect, it } from 'vitest';
import type { Kontenblatt, SaldenlisteZeile } from '../api/hooks';
import { auszugAbgleich, saldenGruppen } from './saldenGruppen';

const z = (konto: string, typ: SaldenlisteZeile['typ'], ebCent: number, sollCent: number, habenCent: number): SaldenlisteZeile => ({ konto, name: `Konto ${konto}`, typ, ebCent, sollCent, habenCent, saldoCent: ebCent + sollCent - habenCent });
const liste = [z('1200', 'aktiv', 402_150, 305_210, 228_145), z('1000', 'aktiv', 1_462_318, 0, 0), z('0800', 'passiv', -2_500_000, 0, 0), z('4806', 'aufwand', 0, 141_235, 0), z('8400', 'ertrag', 0, 0, 300_000), z('1571', 'steuer', 0, 0, 0)];

describe('saldenGruppen', () => {
  it('gruppiert nach Kontotyp in Bilanz- vor GuV-Reihenfolge, sortiert nach Nummer, ohne Konten ohne Werte', () => {
    const g = saldenGruppen(liste, 'bewegung');
    expect(g.map((x) => [x.name, x.zeilen.map((y) => y.konto), x.saldoCent])).toEqual([
      ['Aktivkonten', ['1000', '1200'], 1_941_533],
      ['Passivkonten', ['0800'], -2_500_000],
      ['Aufwand', ['4806'], 141_235],
      ['Ertrag', ['8400'], -300_000],
    ]);
    expect(g[0]!.maxCent).toBe(1_462_318);
  });

  it('filtert Bilanz- und GuV-Konten', () => {
    expect(saldenGruppen(liste, 'bilanz').map((x) => x.schluessel)).toEqual(['aktiv', 'passiv']);
    expect(saldenGruppen(liste, 'guv').map((x) => x.schluessel)).toEqual(['aufwand', 'ertrag']);
  });

  it('vergleicht den letzten Kontoauszug mit dem Buchsaldo am selben Tag', () => {
    const blatt: Kontenblatt = { konto: '1200', name: 'Bank', typ: 'aktiv', ebCent: 402_150, schlussCent: 479_215, zeilen: [
      { buchungId: 1, datum: '2026-09-30', belegnummer: 'a', text: 'a', sollCent: 0, habenCent: 2_180, laufendCent: 481_042 },
      { buchungId: 2, datum: '2026-10-14', belegnummer: 'b', text: 'b', sollCent: 0, habenCent: 1_827, laufendCent: 479_215 },
    ] };
    expect(auszugAbgleich(blatt, [{ id: 1, konto: '1200', datum: '2026-09-30', saldoCent: 481_042 }, { id: 2, konto: '1000', datum: '2026-10-30', saldoCent: 1 }])).toEqual({ datum: '2026-09-30', bankCent: 481_042, buchCent: 481_042 });
    expect(auszugAbgleich(blatt, [])).toBeNull();
  });
});
