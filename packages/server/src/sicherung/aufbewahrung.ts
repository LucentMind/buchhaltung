import { leseArchivName, stempel } from './namen';

export const BEHALTE_NEUESTE = 10;
export const BEHALTE_MONATE = 12;

/**
 * Archive im Zielordner, die die Aufbewahrungsregel löscht: behalten werden die 10 neuesten, je Monat der
 * letzten 12 Monate (einschließlich des laufenden) die letzte und je Jahr die letzte. Andere Namen kommen nie vor.
 */
export function zuLoeschen(namen: string[], jetztMs: number): string[] {
  const archive = namen.flatMap((n) => {
    const a = leseArchivName(n);
    return a ? [a] : [];
  }).sort((a, b) => b.schluessel.localeCompare(a.schluessel));
  const behalten = new Set(archive.slice(0, BEHALTE_NEUESTE).map((a) => a.name));
  const jetzt = stempel(jetztMs);
  const monatJetzt = Number(jetzt.slice(0, 4)) * 12 + Number(jetzt.slice(5, 7)) - 1;
  const monate = new Set<number>();
  const jahre = new Set<number>();
  // Neueste zuerst: das erste Archiv je Monat und Jahr ist das letzte darin.
  for (const a of archive) {
    const monat = a.jahr * 12 + a.monat - 1;
    if (monatJetzt - monat < BEHALTE_MONATE && !monate.has(monat)) {
      monate.add(monat);
      behalten.add(a.name);
    }
    if (!jahre.has(a.jahr)) {
      jahre.add(a.jahr);
      behalten.add(a.name);
    }
  }
  return archive.filter((a) => !behalten.has(a.name)).map((a) => a.name);
}
