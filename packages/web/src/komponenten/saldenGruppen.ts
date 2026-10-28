import type { KontoTyp } from '@buchhaltung/shared';
import type { Kontenblatt, KontoauszugSaldo, SaldenlisteZeile } from '../api/hooks';

export type SaldenFilter = 'bewegung' | 'bilanz' | 'guv';
export interface SaldenGruppe { schluessel: KontoTyp; name: string; bilanz: boolean; zeilen: SaldenlisteZeile[]; saldoCent: number; maxCent: number }

const GRUPPEN: { schluessel: KontoTyp; name: string; bilanz: boolean }[] = [
  { schluessel: 'aktiv', name: 'Aktivkonten', bilanz: true },
  { schluessel: 'passiv', name: 'Passivkonten', bilanz: true },
  { schluessel: 'eigenkapital_ergebnis', name: 'Eigenkapital und Ergebnis', bilanz: true },
  { schluessel: 'steuer', name: 'Steuerkonten', bilanz: true },
  { schluessel: 'aufwand', name: 'Aufwand', bilanz: false },
  { schluessel: 'ertrag', name: 'Ertrag', bilanz: false },
];

const hatWerte = (z: SaldenlisteZeile) => z.ebCent !== 0 || z.sollCent !== 0 || z.habenCent !== 0 || z.saldoCent !== 0;

export function saldenGruppen(liste: SaldenlisteZeile[], filter: SaldenFilter): SaldenGruppe[] {
  return GRUPPEN.filter((g) => filter === 'bewegung' || g.bilanz === (filter === 'bilanz'))
    .map((g) => {
      const zeilen = liste.filter((z) => z.typ === g.schluessel && hatWerte(z)).sort((a, b) => a.konto.localeCompare(b.konto));
      return { ...g, zeilen, saldoCent: zeilen.reduce((s, z) => s + z.saldoCent, 0), maxCent: Math.max(0, ...zeilen.map((z) => Math.abs(z.saldoCent))) };
    })
    .filter((g) => g.zeilen.length > 0);
}

/** Letzter gespeicherter Kontoauszugssaldo des Kontos und der Buchsaldo am selben Tag. */
export function auszugAbgleich(blatt: Kontenblatt, salden: KontoauszugSaldo[]): { datum: string; bankCent: number; buchCent: number } | null {
  const s = salden.filter((x) => x.konto === blatt.konto).sort((a, b) => b.datum.localeCompare(a.datum))[0];
  if (!s) return null;
  let buch = blatt.ebCent;
  for (const z of blatt.zeilen) if (z.datum <= s.datum) buch = z.laufendCent;
  return { datum: s.datum, bankCent: s.saldoCent, buchCent: buch };
}
