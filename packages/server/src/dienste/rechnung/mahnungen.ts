import { ersetzePlatzhalter, formatEuro, MahnungEingabeSchema, type Cent, type MahnungInfo } from '@buchhaltung/shared';
import type { Db } from '../../db/connect';
import { datumDe } from '../../export/csv';
import { ValidierungsFehler } from '../../fehler';
import { leseRechnungEinstellung } from './einstellung';
import { holeRow, offenCent } from './lesen';
import { plusTage } from './rechnungen';

interface Letzte { stufe: number; frist: string }

function pruefeMahnbar(db: Db, rechnungId: number, datum: string): { offen: Cent; letzte: Letzte | undefined; nummer: string; rechnungsdatum: string } {
  const r = holeRow(db, rechnungId);
  if (r.status !== 'festgeschrieben' || (r.art !== 'rechnung' && r.art !== 'altposten')) throw new ValidierungsFehler('Gemahnt werden nur festgeschriebene Rechnungen');
  const offen = offenCent(db, r);
  if (offen <= 0) throw new ValidierungsFehler(`Rechnung ${r.nummer} ist nicht offen`);
  if (!r.faellig_am || r.faellig_am >= datum) throw new ValidierungsFehler(`Rechnung ${r.nummer} ist erst am ${datumDe(r.faellig_am ?? r.rechnungsdatum)} fällig`);
  const letzte = db.prepare('SELECT stufe, frist FROM mahnung WHERE rechnung_id = ? ORDER BY stufe DESC LIMIT 1').get(rechnungId) as Letzte | undefined;
  if (letzte && letzte.stufe >= 3) throw new ValidierungsFehler('Die letzte Mahnung ist bereits erstellt');
  return { offen, letzte, nummer: r.nummer!, rechnungsdatum: r.rechnungsdatum };
}

export function mahnVorschlag(db: Db, rechnungId: number, heute: string): { stufe: 1 | 2 | 3; datum: string; frist: string; text: string; offenCent: Cent; warnung: string | null } {
  const m = pruefeMahnbar(db, rechnungId, heute);
  const e = leseRechnungEinstellung(db, Number(heute.slice(0, 4)));
  const stufe = ((m.letzte?.stufe ?? 0) + 1) as 1 | 2 | 3;
  const frist = plusTage(heute, e.mahnfristTage);
  const vorlage = stufe === 1 ? e.textMahnung1 : stufe === 2 ? e.textMahnung2 : e.textMahnung3;
  const text = ersetzePlatzhalter(vorlage, { nummer: m.nummer, datum: datumDe(m.rechnungsdatum), offen: formatEuro(m.offen), frist: datumDe(frist) });
  const warnung = m.letzte && m.letzte.frist >= heute ? `Die Frist der vorigen Stufe läuft noch bis ${datumDe(m.letzte.frist)}` : null;
  return { stufe, datum: heute, frist, text, offenCent: m.offen, warnung };
}

export function mahnungAnlegen(db: Db, rechnungId: number, eingabe: unknown, heute: string): MahnungInfo {
  const e = MahnungEingabeSchema.parse(eingabe);
  const m = pruefeMahnbar(db, rechnungId, e.datum);
  if (m.letzte && m.letzte.frist >= e.datum && !e.frueher) throw new ValidierungsFehler(`Die Frist der vorigen Stufe läuft noch bis ${datumDe(m.letzte.frist)}; zum Vorziehen bestätigen`);
  if (e.frist <= e.datum) throw new ValidierungsFehler('Die neue Frist muss nach dem Mahndatum liegen');
  if (e.datum > heute) throw new ValidierungsFehler('Das Mahndatum liegt in der Zukunft');
  const stufe = (m.letzte?.stufe ?? 0) + 1;
  const info = db.prepare('INSERT INTO mahnung (rechnung_id, stufe, datum, frist, offen_cent, text) VALUES (?, ?, ?, ?, ?, ?)').run(rechnungId, stufe, e.datum, e.frist, m.offen, e.text);
  return { id: Number(info.lastInsertRowid), stufe, datum: e.datum, frist: e.frist, offenCent: m.offen, text: e.text };
}
