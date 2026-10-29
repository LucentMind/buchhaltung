const LAUFEND = /\{N:(\d)\}/;

/** Fehlertext oder null. Erlaubt sind {N:k} (genau einmal, k = 1…9) und {JJJJ}. */
export function pruefeNummernformat(format: string): string | null {
  const treffer = format.match(/\{N:\d\}/g) ?? [];
  if (treffer.length === 0) return 'Das Format braucht einen Platzhalter {N:k} für die laufende Nummer';
  if (treffer.length > 1) return 'Das Format braucht genau einen Platzhalter {N:k}';
  const stellen = Number(format.match(LAUFEND)![1]);
  if (stellen < 1 || stellen > 9) return 'Stellenzahl in {N:k} muss 1 bis 9 sein';
  const rest = format.replace(LAUFEND, '').replace('{JJJJ}', '');
  if (/[{}]/.test(rest)) return 'Unbekannter Platzhalter; erlaubt sind {N:k} und {JJJJ}';
  if (!/^[A-Za-z0-9\-_/.]*$/.test(rest)) return 'Erlaubt sind Buchstaben, Ziffern und - _ / .';
  if (formatiereNummer(format, 10 ** 9 - 1, 2099).length > 30) return 'Nummern dürfen höchstens 30 Zeichen lang werden';
  return null;
}

export function formatiereNummer(format: string, laufend: number, jahr: number): string {
  const stellen = Number(format.match(LAUFEND)![1]);
  return format.replace('{JJJJ}', String(jahr)).replace(LAUFEND, String(laufend).padStart(stellen, '0'));
}

/** 0 = Kreis ohne Jahr. */
export const kreisJahr = (format: string, jahr: number): number => (format.includes('{JJJJ}') ? jahr : 0);

/** Für den Abgleich im Verwendungszweck: Großbuchstaben, ohne Leerzeichen und Trenner. */
export const normalisiereNummer = (s: string): string => s.toUpperCase().replace(/[\s\-_/.]/g, '');
