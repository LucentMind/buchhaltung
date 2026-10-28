import { formatEuro, type Buchung, type Konto } from '@buchhaltung/shared';
import { datumDe, KONTOTYP_NAMEN } from '../anzeige';
import { buchungsBetrag } from '../buchungHelfer';

export interface SuchTreffer { schluessel: string; titel: string; unter: string; ziel: string }

/** Betrag in Cent, wenn die Eingabe wie ein Betrag aussieht („21,80“, „3046.4“, „18“). */
function alsBetrag(q: string): number | null {
  if (!/^\d{1,9}([.,]\d{1,2})?$/.test(q)) return null;
  return Math.round(Number(q.replace(',', '.')) * 100);
}

/** Höchstens 3 Konten und insgesamt `max` Treffer; Buchungen des Jahres neueste zuerst. */
export function suche(eingabe: string, buchungen: Buchung[], konten: Konto[], max = 8): SuchTreffer[] {
  const q = eingabe.trim().toLowerCase();
  if (q.length < 2) return [];
  const betrag = alsBetrag(q);
  const kontoTreffer = konten
    .filter((k) => k.nummer.startsWith(q) || k.name.toLowerCase().includes(q))
    .slice(0, 3)
    .map((k) => ({ schluessel: `k${k.nummer}`, titel: `${k.nummer} ${k.name}`, unter: KONTOTYP_NAMEN[k.typ], ziel: `/konten?konto=${k.nummer}` }));
  const buchungTreffer = [...buchungen]
    .sort((a, b) => b.datum.localeCompare(a.datum) || b.id - a.id)
    .filter((b) => b.belegnummer.toLowerCase().includes(q) || b.text.toLowerCase().includes(q) || (b.notiz ?? '').toLowerCase().includes(q) || (betrag !== null && b.zeilen.some((z) => z.betragCent === betrag)))
    .map((b) => ({ schluessel: `b${b.id}`, titel: b.text, unter: `${datumDe(b.datum)} · ${b.belegnummer} · ${formatEuro(buchungsBetrag(b))}`, ziel: `/buchen?beleg=${b.id}` }));
  return [...kontoTreffer, ...buchungTreffer].slice(0, max);
}
