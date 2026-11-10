import type { Buchung } from '@buchhaltung/shared';
import { MONATE_LANG } from './anzeige';
import { istAbschlussbuchung } from './buchungHelfer';

export interface JournalFilter { text: string; monat: number | null; konto: string | null; herkunft: Buchung['herkunft'] | null; ohneBeleg: boolean; projekt: number | 'allgemein' | 'umsatz_ohne' | null }
export const LEERER_FILTER: JournalFilter = { text: '', monat: null, konto: null, herkunft: null, ohneBeleg: false, projekt: null };

const istUmsatzkonto = (konto: string) => /^8\d{3}$/.test(konto);

function passtProjekt(b: Buchung, f: JournalFilter['projekt']): boolean {
  const p = b.projektId ?? null;
  if (f === null) return true;
  // Die Ergebnisbuchung des Jahresabschlusses ist nie zuordenbar.
  if ((f === 'allgemein' || f === 'umsatz_ohne') && b.abschlussSchritt === 'ergebnis') return false;
  if (f === 'allgemein') return p === null;
  if (f === 'umsatz_ohne') return p === null && b.zeilen.some((z) => istUmsatzkonto(z.konto));
  return p === f;
}

/** Wert aus `?projekt=`: Zahl, „allgemein“ oder „umsatz_ohne“. */
export function projektFilterAusUrl(wert: string | null): JournalFilter['projekt'] {
  if (wert === 'allgemein' || wert === 'umsatz_ohne') return wert;
  return wert && /^\d+$/.test(wert) ? Number(wert) : null;
}

const BELEG_GRENZE_CENT = 15_000;
const ERFASST: Buchung['herkunft'][] = ['manuell', 'vorlage', 'bankimport'];
const FINANZKONTEN = ['1000', '1200', '1360'];

/** Gleiche Regel wie die Prüfung BELEG_FEHLT: erfasste Buchung über 150 € ohne Beleg, weder Storno noch storniert. */
export function fehltBeleg(b: Buchung, alle: Buchung[]): boolean {
  if (!ERFASST.includes(b.herkunft) || b.stornoFuerId !== null || istAbschlussbuchung(b)) return false;
  if ((b.belege?.length ?? 0) > 0 || alle.some((x) => x.stornoFuerId === b.id)) return false;
  return b.zeilen.filter((z) => z.seite === 'soll').reduce((s, z) => s + z.betragCent, 0) > BELEG_GRENZE_CENT;
}

export function filtereJournal(buchungen: Buchung[], f: JournalFilter): Buchung[] {
  const q = f.text.trim().toLowerCase();
  return buchungen.filter(
    (b) =>
      (!q || b.text.toLowerCase().includes(q) || b.belegnummer.toLowerCase().includes(q) || (b.notiz ?? '').toLowerCase().includes(q)) &&
      (f.monat === null || Number(b.datum.slice(5, 7)) === f.monat) &&
      (f.konto === null || b.zeilen.some((z) => z.konto === f.konto)) &&
      (f.herkunft === null || b.herkunft === f.herkunft) &&
      (!f.ohneBeleg || fehltBeleg(b, buchungen)) &&
      passtProjekt(b, f.projekt),
  );
}

export interface Monatsgruppe { monat: string; titel: string; buchungen: Buchung[]; einnahmenCent: number; ausgabenCent: number }

/** Gruppen je Monat; Einnahmen und Ausgaben sind Soll- bzw. Haben-Bewegungen auf Kasse, Bank und Geldtransit. */
export function nachMonat(buchungen: Buchung[], neuesteZuerst: boolean): Monatsgruppe[] {
  const richtung = neuesteZuerst ? -1 : 1;
  const sortiert = [...buchungen].sort((a, b) => richtung * (a.datum.localeCompare(b.datum) || a.belegnummer.localeCompare(b.belegnummer)));
  const gruppen: Monatsgruppe[] = [];
  for (const b of sortiert) {
    const monat = b.datum.slice(0, 7);
    let g = gruppen[gruppen.length - 1];
    if (!g || g.monat !== monat) {
      g = { monat, titel: `${MONATE_LANG[Number(monat.slice(5, 7)) - 1] ?? monat} ${monat.slice(0, 4)}`, buchungen: [], einnahmenCent: 0, ausgabenCent: 0 };
      gruppen.push(g);
    }
    g.buchungen.push(b);
    for (const z of b.zeilen) {
      if (!FINANZKONTEN.includes(z.konto)) continue;
      if (z.seite === 'soll') g.einnahmenCent += z.betragCent;
      else g.ausgabenCent += z.betragCent;
    }
  }
  return gruppen;
}

export function kontenImJournal(buchungen: Buchung[]): { nummer: string; name: string }[] {
  const karte = new Map<string, string>();
  for (const b of buchungen) for (const z of b.zeilen) if (!karte.has(z.konto)) karte.set(z.konto, z.kontoName);
  return [...karte].map(([nummer, name]) => ({ nummer, name })).sort((a, b) => a.nummer.localeCompare(b.nummer));
}
