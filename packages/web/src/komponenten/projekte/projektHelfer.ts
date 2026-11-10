import type { Buchung, Konto, ProjektStatus } from '@buchhaltung/shared';

export const STATUS_NAMEN: Record<ProjektStatus, string> = { aktiv: 'aktiv', ruhend: 'ruhend', beendet: 'beendet' };

/** Kontonummern der Erfolgskonten; nur Buchungen mit einer solchen Zeile bekommen ein Projekt. */
export const guvKontoMenge = (konten: Konto[]): Set<string> => new Set(konten.filter((k) => k.typ === 'aufwand' || k.typ === 'ertrag').map((k) => k.nummer));
export const hatGuvZeile = (b: Pick<Buchung, 'zeilen'>, guv: Set<string>): boolean => b.zeilen.some((z) => guv.has(z.konto));

export function prozentText(anteil: number | null): string {
  if (anteil === null) return '–';
  return `${(Math.round(anteil * 1000) / 10).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

/**
 * Rückfrage vor einer Sammelzuordnung: nötig, wenn kein Projektfilter gesetzt ist (alle Buchungen des Journals)
 * oder wenn Buchungen schon einem anderen Projekt gehören. Sonst null.
 */
export function sammelBestaetigung(buchungen: { projektId?: number | null }[], filterProjekt: unknown, ziel: number | null, projekte: { id: number; name: string }[]): string | null {
  const ueberschreibt = buchungen.some((b) => b.projektId != null && b.projektId !== ziel);
  if (filterProjekt !== null && !ueberschreibt) return null;
  const name = ziel === null ? 'Allgemein' : `„${projekte.find((p) => p.id === ziel)?.name ?? ziel}“`;
  return `${buchungen.length} Buchungen dem Projekt ${name} zuordnen? Bestehende Zuordnungen werden überschrieben.`;
}

/** Projekt einer Vorlage als Vorgabe, nur solange es aktiv ist (der Server bucht sonst allgemein). */
export function vorlagenProjekt(vorlage: { projektId: number | null } | undefined, projekte: { id: number; status: string }[]): number | null {
  const id = vorlage?.projektId ?? null;
  return id !== null && projekte.some((p) => p.id === id && p.status === 'aktiv') ? id : null;
}
