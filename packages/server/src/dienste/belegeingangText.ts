import { istGueltigesIsoDatum } from '@buchhaltung/shared';
import { getDocumentProxy } from 'unpdf';

export interface Belegwerte {
  datum: string | null;
  betragCent: number | null;
  aussteller: string | null;
  rechnungsnummer: string | null;
}
export interface Textergebnis { werte: Belegwerte; erkannt: boolean; hinweis: string | null }

export const LEERE_WERTE: Belegwerte = { datum: null, betragCent: null, aussteller: null, rechnungsnummer: null };
const MAX_SEITEN = 5;

/** Betrag: deutsch (1.234,56 / 59,99) oder englisch (1,234.56 / 59.99), nicht Teil einer längeren Zahl oder eines Datums (15.03.2025). */
const BETRAG = /(\d{1,3}(?:[. ]\d{3})+,\d{2}|\d+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})(?!\d|\.\d)/;
/** Wortanfang verlangt: „Subtotal“ und „Zwischensumme“ zählen nicht. */
const BETRAG_SCHLUESSEL = /\b(gesamtbetrag|rechnungsbetrag|endbetrag|zahlbetrag|zu zahlen|gesamt|summe|brutto|total)/gi;
const DATUM = /(\d{1,2})\.(\d{1,2})\.(\d{4})|(\d{4})-(\d{2})-(\d{2})/g;
/** Reihenfolge = Vorrang. */
const DATUM_SCHLUESSEL = ['rechnungsdatum', 'belegdatum', 'invoice date', 'datum', 'date', 'leistungsdatum'];
const NUMMER = /(?:rechnungs-?\s?(?:nr|nummer)|rechnung\s+nr|invoice\s+(?:no|number|#)|beleg-?nr)\.?\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9\-/._]{2,39})/i;

function centAus(s: string): number {
  const deutsch = /,\d{2}$/.test(s);
  const zahl = deutsch ? s.replace(/[. ]/g, '').replace(',', '.') : s.replace(/,/g, '');
  return Math.round(Number(zahl) * 100);
}

function datenIn(text: string): string[] {
  const gefunden: string[] = [];
  for (const m of text.matchAll(DATUM)) {
    const [j, mo, t] = m[3] ? [m[3], m[2]!, m[1]!] : [m[4]!, m[5]!, m[6]!];
    const iso = `${j}-${mo.padStart(2, '0')}-${t.padStart(2, '0')}`;
    if (istGueltigesIsoDatum(iso)) gefunden.push(iso);
  }
  return [...new Set(gefunden)];
}

/** Rest der Zeile nach einem Treffer, höchstens `laenge` Zeichen. */
function nachTreffer(text: string, ende: number, laenge: number): string {
  return text.slice(ende, ende + laenge).split('\n')[0]!;
}

function betrag(text: string): number | null {
  const werte = new Set<number>();
  for (const m of text.matchAll(BETRAG_SCHLUESSEL)) {
    const rest = nachTreffer(text, m.index! + m[0].length, 40);
    const ziffer = rest.search(/\d/);
    if (ziffer === -1) continue;
    // Zwischensummen wie „Summe netto“ oder „Gesamt-Netto“ zählen nicht.
    if (/netto/i.test(rest.slice(0, ziffer))) continue;
    const b = BETRAG.exec(rest.slice(ziffer));
    if (b && b.index === 0) werte.add(centAus(b[1]!));
  }
  return werte.size === 1 ? [...werte][0]! : null;
}

function datum(text: string): string | null {
  const klein = text.toLowerCase();
  for (const schluessel of DATUM_SCHLUESSEL) {
    const re = new RegExp(`\\b${schluessel}\\b`, 'g');
    const daten = new Set<string>();
    for (const m of klein.matchAll(re)) for (const d of datenIn(nachTreffer(text, m.index + m[0].length, 30))) daten.add(d);
    if (daten.size === 1) return [...daten][0]!;
  }
  const alle = datenIn(text);
  return alle.length === 1 ? alle[0]! : null;
}

function aussteller(text: string): string | null {
  const zeile = text.split('\n').map((s) => s.replace(/\s+/g, ' ').trim()).find((s) => /[A-Za-zÄÖÜäöüß]{3}/.test(s));
  return zeile ? zeile.slice(0, 80).trim() : null;
}

/** Werte aus dem Text eines Belegs. „Erkannt“ heißt: genau ein Datum und genau ein Gesamtbetrag. */
export function werteAusText(text: string): Textergebnis {
  const werte: Belegwerte = {
    datum: datum(text),
    betragCent: betrag(text),
    aussteller: aussteller(text),
    rechnungsnummer: NUMMER.exec(text)?.[1]?.replace(/[.]+$/, '') ?? null,
  };
  const erkannt = werte.datum !== null && werte.betragCent !== null;
  return { werte, erkannt, hinweis: erkannt ? null : 'Datum oder Betrag nicht eindeutig' };
}

/** Liest die Textebene der ersten fünf Seiten; Zeilenenden kommen aus hasEOL der Textelemente. */
export async function liesTextebene(daten: Buffer): Promise<Textergebnis> {
  let text = '';
  try {
    const pdf = await getDocumentProxy(new Uint8Array(daten), { verbosity: 0 });
    try {
      for (let n = 1; n <= Math.min(pdf.numPages, MAX_SEITEN); n++) {
        const inhalt = await (await pdf.getPage(n)).getTextContent();
        for (const item of inhalt.items) if ('str' in item) text += item.str + (item.hasEOL ? '\n' : ' ');
        text += '\n';
      }
    } finally {
      // pdf.js kennt hier kein PDFDocumentProxy.destroy(); freigegeben wird über die Ladeaufgabe.
      await pdf.loadingTask.destroy();
    }
  } catch {
    return { werte: { ...LEERE_WERTE }, erkannt: false, hinweis: 'PDF nicht lesbar (verschlüsselt oder beschädigt)' };
  }
  if (text.trim() === '') return { werte: { ...LEERE_WERTE }, erkannt: false, hinweis: 'PDF ohne Textebene (Scan)' };
  return werteAusText(text);
}
