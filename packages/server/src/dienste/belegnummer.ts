import type { Db } from '../db/connect';

/** Nächste freie Nummer `JJJJ-MM-NNN` für Jahr und Monat des Datums. */
export function naechsteBelegnummer(db: Db, geschaeftsjahrId: number, datum: string): string {
  const praefix = `${datum.slice(0, 4)}-${datum.slice(5, 7)}-`;
  const zeile = db
    .prepare(
      `SELECT MAX(CAST(substr(belegnummer, 9) AS INTEGER)) AS max
       FROM buchung
       WHERE geschaeftsjahr_id = ? AND belegnummer LIKE ? AND length(belegnummer) = 11`,
    )
    .get(geschaeftsjahrId, `${praefix}%`) as { max: number | null };
  return `${praefix}${String((zeile.max ?? 0) + 1).padStart(3, '0')}`;
}
