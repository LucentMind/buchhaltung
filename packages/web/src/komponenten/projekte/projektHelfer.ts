import type { Buchung, Konto, ProjektStatus } from '@buchhaltung/shared';

export const STATUS_NAMEN: Record<ProjektStatus, string> = { aktiv: 'aktiv', ruhend: 'ruhend', beendet: 'beendet' };

/** Kontonummern der Erfolgskonten; nur Buchungen mit einer solchen Zeile bekommen ein Projekt. */
export const guvKontoMenge = (konten: Konto[]): Set<string> => new Set(konten.filter((k) => k.typ === 'aufwand' || k.typ === 'ertrag').map((k) => k.nummer));
export const hatGuvZeile = (b: Pick<Buchung, 'zeilen'>, guv: Set<string>): boolean => b.zeilen.some((z) => guv.has(z.konto));

export function prozentText(anteil: number | null): string {
  if (anteil === null) return '–';
  return `${(Math.round(anteil * 1000) / 10).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}
