import { BUNDESLAENDER, formatEuro, pruefeSteuernummer, steuernummer13, type Bundesland } from '@buchhaltung/shared';

/** Muster für die Prüfung vor der Veröffentlichung. Alle Ausdrücke tragen das Flag g (für matchAll). */
export interface Muster {
  name: string;
  regex: RegExp;
  /** true, wenn ein Treffer erlaubt ist (z. B. Beispiel-IBAN). */
  ausnahme?: (treffer: string) => boolean;
}

export interface Treffer {
  ort: string;
  zeile: number;
  muster: string;
  auszug: string;
}

/** Öffentliche Beispiel-IBANs, die in Tests und Doku stehen dürfen. */
export const BEISPIEL_IBANS = new Set(['DE89370400440532013000', 'DE02120300000000202051']);
/** Deren Kontoteil (ohne Land und Prüfziffer): dieselbe Beispiel-IBAN mit falscher Prüfziffer bleibt ein Beispiel. */
const BEISPIEL_KONTEN = new Set([...BEISPIEL_IBANS].map((i) => i.slice(4)));

const maskiere = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const ALLGEMEINE_MUSTER: Muster[] = [
  { name: 'IBAN', regex: /(?<![A-Z0-9])DE\d{2}(?: ?\d{4}){4} ?\d{2}(?!\d)/g, ausnahme: (t) => BEISPIEL_KONTEN.has(t.replace(/ /g, '').slice(4)) },
  { name: 'Anthropic-API-Key', regex: /sk-ant-[A-Za-z0-9_-]{16,}/g },
  { name: 'privater Schlüssel', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'API-Key mit Wert', regex: /ANTHROPIC_API_KEY\s*=\s*['"]?[A-Za-z0-9_-]{8,}/g },
];

/** Ein Muster für eine Liste fester Texte (ohne Groß-/Kleinschreibung); Texte unter vier Zeichen bleiben außen vor. */
export function literalMuster(name: string, werte: string[]): Muster | null {
  const eindeutig = [...new Set(werte.map((w) => w.trim()).filter((w) => w.length >= 4))].sort((a, b) => b.length - a.length);
  if (eindeutig.length === 0) return null;
  return { name, regex: new RegExp(eindeutig.map(maskiere).join('|'), 'giu') };
}

/** Zeilen der Sperrliste: Literal je Zeile, `re:<Ausdruck>` für reguläre Ausdrücke, `#` für Kommentare. */
export function leseSperrliste(text: string): Muster[] {
  const literale: string[] = [];
  const ausdruecke: Muster[] = [];
  text.split(/\r?\n/).forEach((roh, i) => {
    const z = roh.trim();
    if (z === '' || z.startsWith('#')) return;
    if (z.startsWith('re:')) ausdruecke.push({ name: `Sperrliste Zeile ${i + 1}`, regex: new RegExp(z.slice(3), 'giu') });
    else literale.push(z);
  });
  const l = literalMuster('Sperrliste', literale);
  return l ? [l, ...ausdruecke] : ausdruecke;
}

/** Schreibweisen eines Betrags in Oberfläche, CSV, Tests und Code. */
export function betragsFormen(cent: number): string[] {
  const abs = Math.abs(cent);
  const deutsch = formatEuro(abs).replace(' €', '');
  const ohnePunkt = deutsch.replace(/\./g, '');
  const englisch = ohnePunkt.replace(',', '.');
  const unterstrich = String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, '_');
  return [...new Set([deutsch, ohnePunkt, englisch, unterstrich, String(abs)])];
}

/** Beträge ab 100 € mit Centanteil; runde und kleine Beträge wären zu häufig, um etwas zu verraten. */
export function betragsMuster(cents: number[]): Muster | null {
  const relevant = [...new Set(cents.map((c) => Math.abs(c)))].filter((c) => c >= 10_000 && c % 100 !== 0);
  if (relevant.length === 0) return null;
  const formen = relevant.flatMap(betragsFormen).sort((a, b) => b.length - a.length);
  return { name: 'Betrag aus den echten Daten', regex: new RegExp(`(?<![\\d.,_])(?:${formen.map(maskiere).join('|')})(?![\\d_]|[.,]\\d)`, 'gu') };
}

export function finde(text: string, ort: string, muster: Muster[]): Treffer[] {
  const treffer: Treffer[] = [];
  text.split('\n').forEach((zeile, i) => {
    for (const m of muster) {
      for (const t of zeile.matchAll(m.regex)) {
        if (m.ausnahme?.(t[0])) continue;
        const start = t.index ?? 0;
        treffer.push({ ort, zeile: i + 1, muster: m.name, auszug: zeile.slice(Math.max(0, start - 30), start + t[0].length + 30).trim() });
      }
    }
  });
  return treffer;
}

/** Texte, die für eine Datei zu durchsuchen sind: UTF-8, bei ungültigen Bytes zusätzlich die Latin-1-Lesart. */
export function texte(inhalt: Buffer): string[] {
  const utf8 = inhalt.toString('utf8');
  return utf8.includes('\uFFFD') ? [utf8, inhalt.toString('latin1')] : [utf8];
}

/** Werte aus den Stammdaten, die nicht in die Veröffentlichung gehören: Rohwerte und abgeleitete Schreibweisen. */
export function stammdatenWerte(s: { firma?: string; handelsregisternummer?: string; steuernummer?: string; bundesland?: string; [k: string]: unknown }): string[] {
  const werte = Object.values(s).filter((v): v is string => typeof v === 'string');
  const stnr = s.steuernummer?.trim();
  if (stnr) {
    werte.push(stnr.replace(/\D/g, ''));
    const land = (BUNDESLAENDER as readonly string[]).includes(s.bundesland ?? '') ? (s.bundesland as Bundesland) : 'BY';
    if (pruefeSteuernummer(stnr, land)) werte.push(steuernummer13(stnr, land));
  }
  const ziffern = s.handelsregisternummer?.replace(/\D/g, '') ?? '';
  if (ziffern.length >= 5) werte.push(ziffern);
  const firmenwort = s.firma?.trim().split(/\s+/)[0];
  if (firmenwort) werte.push(firmenwort);
  return werte;
}
