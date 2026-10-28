export type Cent = number;

const DE_MIT_TAUSENDER = /^-?\d{1,3}(\.\d{3})+(,\d{1,2})?$/;
const DE_OHNE_TAUSENDER = /^-?\d+(,\d{1,2})?$/;
const PUNKT_DEZIMAL = /^-?\d+(\.\d+)?$/;

/**
 * Liest einen Betrag aus Excel oder Formular in Cent.
 *
 * Heuristik für Strings mit Punkt ohne Komma: Die Form `x.yyy` mit genau drei Ziffern
 * nach dem Punkt wird als Tausendergruppe gelesen, nicht als Dezimalzahl. So ergibt
 * `'1.250'` 1.250,00 € (125_000 Cent). Dezimalbrüche mit Punkt werden nur erkannt,
 * wenn der Nachkommateil nicht genau drei Ziffern hat (z. B. `'1250.4'`, `'47.35'`).
 */
export function parseBetrag(eingabe: string | number): Cent {
  if (typeof eingabe === 'number') {
    if (!Number.isFinite(eingabe)) throw new Error(`Ungültiger Betrag: ${eingabe}`);
    return Math.round(eingabe * 100) || 0;
  }
  const s = eingabe.replace(/[\s€]/g, '');
  if (s === '') throw new Error('Leerer Betrag');
  let normalisiert: string;
  if (DE_MIT_TAUSENDER.test(s)) normalisiert = s.replace(/\./g, '').replace(',', '.');
  else if (DE_OHNE_TAUSENDER.test(s)) normalisiert = s.replace(',', '.');
  else if (PUNKT_DEZIMAL.test(s)) normalisiert = s;
  else throw new Error(`Ungültiger Betrag: ${eingabe}`);
  return Math.round(Number(normalisiert) * 100) || 0;
}

export function formatEuro(cent: Cent): string {
  const vorzeichen = cent < 0 ? '-' : '';
  const abs = Math.abs(cent);
  const euro = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const rest = (abs % 100).toString().padStart(2, '0');
  return `${vorzeichen}${euro},${rest} €`;
}

/** Trennt einen Bruttobetrag in Netto und Steuer; Netto wird kaufmännisch gerundet. */
export function steuerSplit(bruttoCent: Cent, satzProzent: number): { nettoCent: Cent; steuerCent: Cent } {
  if (bruttoCent < 0) throw new Error('Brutto muss größer oder gleich null sein');
  if (satzProzent === 0) return { nettoCent: bruttoCent, steuerCent: 0 };
  const nettoCent = Math.round((bruttoCent * 100) / (100 + satzProzent));
  return { nettoCent, steuerCent: bruttoCent - nettoCent };
}
