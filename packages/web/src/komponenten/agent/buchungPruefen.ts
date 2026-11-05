import { formatEuro } from '@buchhaltung/shared';
import { betragFehler } from '../ui/pruefHelfer';

const KONTO = /^\d{4}$/;

function istIsoDatum(s: unknown): boolean {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const positivGanz = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n > 0;

/** Prüft die bearbeitete einfache Buchung; liefert je Eingabefeld die Meldung. */
export function einfachFehler(f: { datum: string; brutto: string; entgelt: string; finanzkonto: string; gegenkonto: string }): Record<string, string | undefined> {
  return {
    datum: istIsoDatum(f.datum) ? undefined : 'Das Datum muss ein gültiges Datum im Format JJJJ-MM-TT sein.',
    brutto: betragFehler(f.brutto),
    entgelt: betragFehler(f.entgelt, { pflicht: false }),
    finanzkonto: KONTO.test(f.finanzkonto) ? undefined : 'Das Finanzkonto muss vierstellig sein.',
    gegenkonto: KONTO.test(f.gegenkonto) ? undefined : 'Das Gegenkonto muss vierstellig sein.',
  };
}

/** Prüft die Zeilen einer bearbeiteten Mehrzeilenbuchung (Summenprüfung Soll = Haben); liefert eine Fehlermeldung oder `null`. */
export function pruefeZeilen(zeilen: unknown): string | null {
  if (!Array.isArray(zeilen) || zeilen.length < 2) return 'Eine Buchung braucht mindestens zwei Zeilen.';
  let soll = 0;
  let haben = 0;
  for (const [i, z] of zeilen.entries()) {
    const zeile = (z ?? {}) as Record<string, unknown>;
    const nr = `Zeile ${i + 1}`;
    if (typeof zeile['konto'] !== 'string' || !KONTO.test(zeile['konto'])) return `${nr}: Das Konto muss vierstellig sein.`;
    if (zeile['seite'] !== 'soll' && zeile['seite'] !== 'haben') return `${nr}: Die Seite muss soll oder haben sein.`;
    if (!positivGanz(zeile['betragCent'])) return `${nr}: Der Betrag muss eine positive ganze Cent-Zahl sein.`;
    if (zeile['seite'] === 'soll') soll += zeile['betragCent'] as number; else haben += zeile['betragCent'] as number;
  }
  if (soll !== haben) return `Soll und Haben stimmen nicht überein: Soll ${formatEuro(soll)}, Haben ${formatEuro(haben)}.`;
  return null;
}
