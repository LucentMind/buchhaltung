import { formatEuro } from '@buchhaltung/shared';

const KONTO = /^\d{4}$/;

function istIsoDatum(s: unknown): boolean {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const positivGanz = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n > 0;

/** Prüft die bearbeitete einfache Buchung; liefert eine Fehlermeldung oder `null`. */
export function pruefeEinfach(b: { datum: unknown; bruttoCent: unknown; finanzkonto: unknown; gegenkonto: unknown; entgeltCent?: unknown }): string | null {
  if (!istIsoDatum(b.datum)) return 'Das Datum muss ein gültiges Datum im Format JJJJ-MM-TT sein.';
  if (!positivGanz(b.bruttoCent)) return 'Der Betrag muss größer als 0 sein.';
  if (b.entgeltCent !== undefined && !positivGanz(b.entgeltCent)) return 'Das Entgelt muss größer als 0 sein.';
  if (typeof b.finanzkonto !== 'string' || !KONTO.test(b.finanzkonto)) return 'Das Finanzkonto muss vierstellig sein.';
  if (typeof b.gegenkonto !== 'string' || !KONTO.test(b.gegenkonto)) return 'Das Gegenkonto muss vierstellig sein.';
  return null;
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
