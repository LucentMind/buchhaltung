import { parseCsvBetrag, type Cent } from '@buchhaltung/shared';

/** Marker, ab denen der Buchungstext nur noch Technik enthält (Kartennummer, Referenzen). */
const MARKER = ['Karte Nr.', 'End-to-End-Ref.', 'Kundenreferenz', 'Mandatsref', 'Gläubiger-ID'];
const IBAN = /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/;
const EU_LAENDER = new Set(['AT', 'BE', 'BG', 'CY', 'CZ', 'DK', 'EE', 'EL', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK']);
const DRITTLAENDER = new Set(['AU', 'CA', 'CH', 'CN', 'GB', 'IL', 'IN', 'JP', 'NO', 'SG', 'US']);

export const zusammenziehen = (text: string): string => text.replace(/\s+/g, ' ').trim();
const normal = (text: string): string => zusammenziehen(text).toLowerCase();

/** Auslandseinsatzentgelt aus „Entgelt Auslandseinsatz: 5,61 EUR“; 0, wenn keins im Text steht. */
export function entgeltAusText(text: string): Cent {
  const m = /Entgelt Auslandseinsatz:\s*(\d+(?:\.\d{3})*,\d{2})\s*EUR/i.exec(text);
  return m ? parseCsvBetrag(m[1]!, ',') : 0;
}

/** Buchungstext bis vor den ersten Marker oder die erste IBAN, Leerzeichen zusammengezogen. */
export function kurztext(text: string): string {
  let ende = text.length;
  for (const m of MARKER) {
    const i = text.indexOf(m);
    if (i >= 0 && i < ende) ende = i;
  }
  const iban = IBAN.exec(text);
  if (iban && iban.index < ende) ende = iban.index;
  return zusammenziehen(text.slice(0, ende));
}

/** Schlüssel einer Gegenpartei für die Historie: erstes Wort aus mindestens drei Buchstaben oder Ziffern, in Großbuchstaben. */
export function gegenparteiSchluessel(text: string): string | null {
  const m = /[A-Za-zÄÖÜäöüß0-9]{3,}/.exec(text);
  return m ? m[0].toUpperCase() : null;
}

/** Reverse-Charge-Vorschlag aus einem Länderkürzel am Textende; DE und unbekannte Kürzel ergeben null. */
export function landVorschlag(text: string): { land: string; steuerschluessel: 'RC19_EU' | 'RC19_DRITT' } | null {
  const m = /\s([A-Z]{2})$/.exec(text.trim());
  if (!m) return null;
  const land = m[1]!;
  if (EU_LAENDER.has(land)) return { land, steuerschluessel: 'RC19_EU' };
  if (DRITTLAENDER.has(land)) return { land, steuerschluessel: 'RC19_DRITT' };
  return null;
}

/**
 * Gegenpartei und Buchungstext „Gegenpartei · Zweck“ (höchstens 200 Zeichen).
 * Ohne Zweck wird der Kurztext als Zweck genommen, wenn die Gegenpartei aus einer Spalte kommt und der Kurztext nicht mit ihr beginnt.
 */
export function textTeile(e: { kurztext: string; partei: string; zweck: string }): { gegenpartei: string; buchungstext: string } {
  const partei = zusammenziehen(e.partei);
  const kurz = zusammenziehen(e.kurztext);
  const gegenpartei = partei || kurz;
  let zweck = zusammenziehen(e.zweck);
  if (!zweck && partei && kurz && !normal(kurz).startsWith(normal(partei))) zweck = kurz;
  if (!gegenpartei) return { gegenpartei: '(ohne Text)', buchungstext: zweck ? zweck.slice(0, 200) : '(ohne Text)' };
  return { gegenpartei, buchungstext: (zweck ? `${gegenpartei} · ${zweck}` : gegenpartei).slice(0, 200) };
}
