import {
  anteileAus, berechneRechnung, minusAnteile,
  type AnteilJeSatz, type Cent, type PositionBerechnet, type PositionEingabe, type Preisart, type RechnungArt, type RechnungDetail, type RechnungFormat,
  type RechnungKopf, type RechnungStatus, type Rechnungsdaten, type SteuerZeile, type Versteuerung, type Zahlstatus, type Zuordnung, type ZuordnungArt,
} from '@buchhaltung/shared';
import type { Db } from '../../db/connect';
import { datumDe } from '../../export/csv';
import { NichtGefundenFehler, ValidierungsFehler } from '../../fehler';
import { projektVon } from '../projektZuordnung';

export interface RechnungRow {
  id: number; art: RechnungArt; bezug_id: number | null; nummer: string | null; status: RechnungStatus; kunde_id: number; kunde_name: string; betreff: string;
  rechnungsdatum: string; leistung_von: string; leistung_bis: string | null; faellig_am: string | null; preisart: Preisart; format: RechnungFormat;
  kaeuferreferenz: string | null; kopftext: string; fusstext: string | null; zahlungstext: string | null; netto_cent: number; steuer_cent: number; brutto_cent: number;
  versteuerung: Versteuerung | null; daten_json: string | null; buchung_id: number | null; datei_sha256: string | null; sichtkopie_sha256: string | null;
  altposten_gebucht: 0 | 1 | null; projekt_id: number | null;
}

export interface PosRow { pos: number; artikel_id: number | null; text: string; menge_milli: number; einheit: PositionEingabe['einheit']; preis_cent: number; steuersatz: PositionEingabe['steuersatz']; befreiungsgrund: string; erloeskonto: string }

export const posEingabe = (p: PosRow): PositionEingabe => ({ artikelId: p.artikel_id, text: p.text, mengeMilli: p.menge_milli, einheit: p.einheit, preisCent: p.preis_cent, steuersatz: p.steuersatz, befreiungsgrund: p.befreiungsgrund, erloeskonto: p.erloeskonto });

export const RECHNUNG_SELECT = 'SELECT r.*, k.name AS kunde_name FROM rechnung r JOIN kunde k ON k.id = r.kunde_id';

/** +1: Kunde schuldet (Rechnung, Altposten); -1: Kunde bekommt (Korrektur, Storno). */
export const richtung = (art: RechnungArt): 1 | -1 => (art === 'korrektur' || art === 'storno' ? -1 : 1);

export function holeRow(db: Db, id: number): RechnungRow {
  const r = db.prepare(`${RECHNUNG_SELECT} WHERE r.id = ?`).get(id) as RechnungRow | undefined;
  if (!r) throw new NichtGefundenFehler(`Rechnung ${id}`);
  return r;
}

/** Text, wenn ein Datum (Zahlung, Korrektur, Storno …) vor dem Rechnungsdatum liegt; sonst null. */
export function vorRechnungsdatum(row: RechnungRow, datum: string): string | null {
  return datum < row.rechnungsdatum ? `Das Datum liegt vor dem Rechnungsdatum der Rechnung ${row.nummer} (${datumDe(row.rechnungsdatum)})` : null;
}

export function pruefeNichtVorRechnung(row: RechnungRow, datum: string): void {
  const text = vorRechnungsdatum(row, datum);
  if (text) throw new ValidierungsFehler(text);
}

const posRows = (db: Db, rechnungId: number): PosRow[] => db.prepare('SELECT * FROM rechnung_position WHERE rechnung_id = ? ORDER BY pos').all(rechnungId) as PosRow[];

export function positionen(db: Db, rechnungId: number, preisart: Preisart): PositionBerechnet[] {
  return berechneRechnung(posRows(db, rechnungId).map(posEingabe), preisart).positionen;
}

/** Festgeschriebene Rechnungen und Altposten tragen ihre Steueraufstellung in daten_json; Entwürfe werden gerechnet. */
export function steuerZeilen(db: Db, row: RechnungRow): SteuerZeile[] {
  if (row.daten_json) return (JSON.parse(row.daten_json) as Pick<Rechnungsdaten, 'steuer'>).steuer;
  return berechneRechnung(posRows(db, row.id).map(posEingabe), row.preisart).steuer;
}

interface ZuordnungRow { id: number; art: ZuordnungArt; datum: string; betrag_cent: number; buchung_id: number | null; belegnummer: string | null; netto_json: string }

function zuordnungRows(db: Db, rechnungId: number, bis?: string): ZuordnungRow[] {
  return db
    .prepare(`SELECT z.id, z.art, z.datum, z.betrag_cent, z.buchung_id, b.belegnummer, z.netto_json FROM zahlung_zuordnung z LEFT JOIN buchung b ON b.id = z.buchung_id
              WHERE z.rechnung_id = ? AND (? IS NULL OR z.datum <= ?) ORDER BY z.datum, z.id`)
    .all(rechnungId, bis ?? null, bis ?? null) as ZuordnungRow[];
}

export function zugeordnet(db: Db, rechnungId: number, bis?: string): { summeCent: Cent; anteile: AnteilJeSatz[] } {
  const rows = zuordnungRows(db, rechnungId, bis);
  const je = new Map<number, AnteilJeSatz>();
  for (const r of rows) {
    for (const a of JSON.parse(r.netto_json) as AnteilJeSatz[]) {
      const x = je.get(a.satz) ?? { satz: a.satz, nettoCent: 0, steuerCent: 0 };
      je.set(a.satz, { satz: a.satz, nettoCent: x.nettoCent + a.nettoCent, steuerCent: x.steuerCent + a.steuerCent });
    }
  }
  return { summeCent: rows.reduce((s, r) => s + r.betrag_cent, 0), anteile: [...je.values()] };
}

export function offenCent(db: Db, row: RechnungRow, bis?: string): Cent {
  if (row.status === 'entwurf') return 0;
  return richtung(row.art) * row.brutto_cent - zugeordnet(db, row.id, bis).summeCent;
}

export function offenJeSatz(db: Db, row: RechnungRow, bis?: string): AnteilJeSatz[] {
  const v = richtung(row.art);
  const soll = anteileAus(steuerZeilen(db, row)).map((a) => ({ satz: a.satz, nettoCent: v * a.nettoCent, steuerCent: v * a.steuerCent }));
  return minusAnteile(soll, zugeordnet(db, row.id, bis).anteile);
}

export const tageZwischen = (von: string, bis: string): number => Math.round((Date.parse(`${bis}T00:00:00Z`) - Date.parse(`${von}T00:00:00Z`)) / 86_400_000);

function zahlstatus(db: Db, row: RechnungRow, offen: Cent): Zahlstatus {
  if (row.status === 'entwurf') return 'entwurf';
  if (row.status === 'storniert' || row.art === 'storno') return 'storniert';
  if (offen === 0) return db.prepare(`SELECT 1 FROM zahlung_zuordnung WHERE rechnung_id = ? AND art = 'ausbuchung'`).get(row.id) ? 'ausgebucht' : 'bezahlt';
  return offen === richtung(row.art) * row.brutto_cent ? 'offen' : 'teilbezahlt';
}

export function kopf(db: Db, row: RechnungRow, heute: string): RechnungKopf {
  const offen = offenCent(db, row);
  const mahnstufe = (db.prepare('SELECT COALESCE(MAX(stufe), 0) AS s FROM mahnung WHERE rechnung_id = ?').get(row.id) as { s: number }).s;
  return {
    id: row.id, art: row.art, bezugId: row.bezug_id, nummer: row.nummer, status: row.status, zahlstatus: zahlstatus(db, row, offen), kundeId: row.kunde_id, kundeName: row.kunde_name,
    betreff: row.betreff, rechnungsdatum: row.rechnungsdatum, leistungVon: row.leistung_von, leistungBis: row.leistung_bis, faelligAm: row.faellig_am, preisart: row.preisart,
    format: row.format, nettoCent: row.netto_cent, steuerCent: row.steuer_cent, bruttoCent: row.brutto_cent, offenCent: offen,
    ueberfaelligTage: offen > 0 && row.faellig_am !== null && row.faellig_am < heute ? tageZwischen(row.faellig_am, heute) : 0,
    mahnstufe, versteuerung: row.versteuerung, buchungId: row.buchung_id, altpostenGebucht: row.altposten_gebucht === null ? null : row.altposten_gebucht === 1,
    projektId: row.projekt_id, buchungProjektId: row.buchung_id === null ? null : projektVon(db, row.buchung_id),
  };
}

export function detail(db: Db, id: number, heute: string): RechnungDetail {
  const row = holeRow(db, id);
  const mahnungen = db.prepare('SELECT id, stufe, datum, frist, offen_cent AS offenCent, text FROM mahnung WHERE rechnung_id = ? ORDER BY stufe, id').all(id) as RechnungDetail['mahnungen'];
  const zuordnungen: Zuordnung[] = zuordnungRows(db, id).map((z) => ({ id: z.id, art: z.art, datum: z.datum, betragCent: z.betrag_cent, buchungId: z.buchung_id, belegnummer: z.belegnummer, anteile: JSON.parse(z.netto_json) as AnteilJeSatz[] }));
  const eingefroren = row.daten_json && row.art !== 'altposten' ? (JSON.parse(row.daten_json) as Rechnungsdaten) : null;
  return {
    ...kopf(db, row, heute),
    kaeuferreferenz: row.kaeuferreferenz, kopftext: row.kopftext, fusstext: row.fusstext, zahlungstext: row.zahlungstext,
    positionen: eingefroren ? eingefroren.positionen : positionen(db, id, row.preisart),
    steuer: steuerZeilen(db, row), zuordnungen, mahnungen, dateiSha256: row.datei_sha256, sichtkopieSha256: row.sichtkopie_sha256,
  };
}

export interface RechnungFilter { status?: 'entwurf' | 'offen' | 'ueberfaellig' | 'bezahlt' | 'storniert'; kundeId?: number; art?: RechnungArt }

export function liste(db: Db, filter: RechnungFilter, heute: string): RechnungKopf[] {
  const rows = db.prepare(`${RECHNUNG_SELECT} WHERE (? IS NULL OR r.kunde_id = ?) AND (? IS NULL OR r.art = ?) ORDER BY r.rechnungsdatum DESC, r.id DESC`)
    .all(filter.kundeId ?? null, filter.kundeId ?? null, filter.art ?? null, filter.art ?? null) as RechnungRow[];
  return rows.map((r) => kopf(db, r, heute)).filter((k) => {
    switch (filter.status) {
      case undefined: return true;
      case 'entwurf': return k.zahlstatus === 'entwurf';
      case 'offen': return k.zahlstatus === 'offen' || k.zahlstatus === 'teilbezahlt';
      case 'ueberfaellig': return k.ueberfaelligTage > 0;
      case 'bezahlt': return k.zahlstatus === 'bezahlt' || k.zahlstatus === 'ausgebucht';
      case 'storniert': return k.zahlstatus === 'storniert';
    }
  });
}
