import { RechnungEinstellungSchema, formatiereNummer, kreisJahr, type RechnungEinstellung } from '@buchhaltung/shared';
import type { Db } from '../../db/connect';
import { AppFehler, ValidierungsFehler } from '../../fehler';
import { erkenneMime } from '../belege';

export type Kreis = 'rechnung' | 'kunde';
export const LOGO_MAX_BYTES = 500 * 1024;

interface Row {
  iban: string; bic: string; bank: string; kontakt_name: string; email: string; telefon: string; website: string; logo_mime: string | null;
  zahlungsziel_tage: number; bagatell_cent: number; mahnfrist_tage: number; format_rechnung: string; format_kunde: string;
  text_zahlung: string; text_fuss_unternehmen: string; text_fuss_privat: string; text_mahnung_1: string; text_mahnung_2: string; text_mahnung_3: string;
}

const leseRow = (db: Db): Row => db.prepare('SELECT * FROM rechnung_einstellung WHERE id = 1').get() as Row;
const formatVon = (r: Row, kreis: Kreis) => (kreis === 'rechnung' ? r.format_rechnung : r.format_kunde);
const UPSERT = 'INSERT INTO nummernkreis (name, jahr, letzte) VALUES (?, ?, ?) ON CONFLICT(name, jahr) DO UPDATE SET letzte = excluded.letzte';

export function letzteNummer(db: Db, kreis: Kreis, kreisjahr: number): number {
  const r = db.prepare('SELECT letzte FROM nummernkreis WHERE name = ? AND jahr = ?').get(kreis, kreisjahr) as { letzte: number } | undefined;
  return r?.letzte ?? 0;
}

export function leseRechnungEinstellung(db: Db, jahr: number): RechnungEinstellung {
  const r = leseRow(db);
  return {
    iban: r.iban, bic: r.bic, bank: r.bank, kontaktName: r.kontakt_name, email: r.email, telefon: r.telefon, website: r.website,
    zahlungszielTage: r.zahlungsziel_tage, bagatellCent: r.bagatell_cent, mahnfristTage: r.mahnfrist_tage,
    formatRechnung: r.format_rechnung, formatKunde: r.format_kunde,
    textZahlung: r.text_zahlung, textFussUnternehmen: r.text_fuss_unternehmen, textFussPrivat: r.text_fuss_privat,
    textMahnung1: r.text_mahnung_1, textMahnung2: r.text_mahnung_2, textMahnung3: r.text_mahnung_3,
    logo: r.logo_mime !== null,
    letzteRechnung: letzteNummer(db, 'rechnung', kreisJahr(r.format_rechnung, jahr)),
    letzteKunde: letzteNummer(db, 'kunde', kreisJahr(r.format_kunde, jahr)),
  };
}

export function schreibeRechnungEinstellung(db: Db, eingabe: unknown, jahr: number): RechnungEinstellung {
  const e = RechnungEinstellungSchema.parse(eingabe);
  if (e.formatRechnung !== leseRow(db).format_rechnung && db.prepare(`SELECT 1 FROM rechnung WHERE status <> 'entwurf' AND art <> 'altposten' LIMIT 1`).get()) {
    throw new ValidierungsFehler('Das Nummernformat für Rechnungen ist fest, sobald eine Rechnung festgeschrieben ist');
  }
  db.prepare(
    `UPDATE rechnung_einstellung SET iban = ?, bic = ?, bank = ?, kontakt_name = ?, email = ?, telefon = ?, website = ?, zahlungsziel_tage = ?, bagatell_cent = ?,
       mahnfrist_tage = ?, format_rechnung = ?, format_kunde = ?, text_zahlung = ?, text_fuss_unternehmen = ?, text_fuss_privat = ?, text_mahnung_1 = ?,
       text_mahnung_2 = ?, text_mahnung_3 = ?, geaendert_am = ? WHERE id = 1`,
  ).run(e.iban, e.bic, e.bank, e.kontaktName, e.email, e.telefon, e.website, e.zahlungszielTage, e.bagatellCent, e.mahnfristTage, e.formatRechnung, e.formatKunde,
    e.textZahlung, e.textFussUnternehmen, e.textFussPrivat, e.textMahnung1, e.textMahnung2, e.textMahnung3, new Date().toISOString());
  return leseRechnungEinstellung(db, jahr);
}

export function vorschauNummer(db: Db, kreis: Kreis, jahr: number): string {
  const format = formatVon(leseRow(db), kreis);
  return formatiereNummer(format, letzteNummer(db, kreis, kreisJahr(format, jahr)) + 1, jahr);
}

/** Ist die Nummer genau so, wie der Rechnungskreis sie später noch vergeben würde (laufende Nummer hinter der letzten vergebenen)?
 *  Bei Formaten mit Jahr zählt nur das aktuelle Jahr; nur dessen Kreis lässt sich in den Einstellungen anheben. */
export function istKuenftigeRechnungsnummer(db: Db, nummer: string, aktuellesJahr: number): boolean {
  const format = formatVon(leseRow(db), 'rechnung');
  const muster = format.split(/(\{N:\d\}|\{JJJJ\})/).map((t) => (t.startsWith('{N:') ? '(?<n>\\d+)' : t === '{JJJJ}' ? '(?<j>\\d{4})' : t.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&'))).join('');
  const g = nummer.match(new RegExp(`^${muster}$`))?.groups;
  if (!g) return false;
  const laufend = Number(g.n);
  const jahr = g.j ? Number(g.j) : aktuellesJahr;
  if (jahr !== aktuellesJahr) return false;
  if (formatiereNummer(format, laufend, jahr) !== nummer) return false;
  return laufend > letzteNummer(db, 'rechnung', kreisJahr(format, jahr));
}

/** Vergibt die nächste Nummer; nur innerhalb einer Transaktion aufrufen. */
export function vergebeNummer(db: Db, kreis: Kreis, jahr: number): string {
  const format = formatVon(leseRow(db), kreis);
  const kj = kreisJahr(format, jahr);
  const naechste = letzteNummer(db, kreis, kj) + 1;
  db.prepare(UPSERT).run(kreis, kj, naechste);
  return formatiereNummer(format, naechste, jahr);
}

export function setzeLetzteNummer(db: Db, kreis: Kreis, letzte: number, jahr: number): void {
  const kj = kreisJahr(formatVon(leseRow(db), kreis), jahr);
  const alt = letzteNummer(db, kreis, kj);
  if (letzte < alt) throw new ValidierungsFehler(`Die letzte vergebene Nummer lässt sich nur erhöhen (bisher ${alt})`);
  db.prepare(UPSERT).run(kreis, kj, letzte);
}

export function setzeLogo(db: Db, daten: Buffer): void {
  if (daten.length > LOGO_MAX_BYTES) throw new AppFehler('LOGO_GROESSE', 'Das Logo ist größer als 500 KB', 400);
  const mime = erkenneMime(daten);
  if (mime !== 'image/png' && mime !== 'image/jpeg') throw new AppFehler('LOGO_TYP', 'Das Logo muss PNG oder JPEG sein', 400);
  db.prepare('UPDATE rechnung_einstellung SET logo = ?, logo_mime = ? WHERE id = 1').run(daten, mime);
}

export function entferneLogo(db: Db): void {
  db.prepare('UPDATE rechnung_einstellung SET logo = NULL, logo_mime = NULL WHERE id = 1').run();
}

export function leseLogo(db: Db): { daten: Buffer; mime: 'image/png' | 'image/jpeg' } | null {
  const r = db.prepare('SELECT logo, logo_mime FROM rechnung_einstellung WHERE id = 1').get() as { logo: Buffer | null; logo_mime: 'image/png' | 'image/jpeg' | null };
  return r.logo && r.logo_mime ? { daten: r.logo, mime: r.logo_mime } : null;
}
