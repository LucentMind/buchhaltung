import type { ProtokollAktion } from '@buchhaltung/shared';
import type { Db } from '../db/connect';

export interface ProtokollEintrag {
  id: number;
  zeitpunkt: string;
  jahr: number;
  buchungId: number | null;
  aktion: ProtokollAktion;
  vorher: unknown;
  nachher: unknown;
  begruendung: string | null;
}

export interface ProtokollEingabe {
  geschaeftsjahrId: number;
  buchungId?: number | null;
  aktion: ProtokollAktion;
  vorher?: unknown;
  nachher?: unknown;
  begruendung?: string | null;
  zeitpunkt?: string;
}

export function schreibeProtokoll(db: Db, e: ProtokollEingabe): void {
  db.prepare(
    `INSERT INTO aenderungsprotokoll (zeitpunkt, geschaeftsjahr_id, buchung_id, aktion, vorher_json, nachher_json, begruendung)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    e.zeitpunkt ?? new Date().toISOString(),
    e.geschaeftsjahrId,
    e.buchungId ?? null,
    e.aktion,
    e.vorher === undefined ? null : JSON.stringify(e.vorher),
    e.nachher === undefined ? null : JSON.stringify(e.nachher),
    e.begruendung ?? null,
  );
}

interface Zeile {
  id: number;
  zeitpunkt: string;
  jahr: number;
  buchung_id: number | null;
  aktion: ProtokollAktion;
  vorher_json: string | null;
  nachher_json: string | null;
  begruendung: string | null;
}

export function leseProtokoll(db: Db, jahr?: number): ProtokollEintrag[] {
  const where = jahr === undefined ? '' : 'WHERE g.jahr = ?';
  const params = jahr === undefined ? [] : [jahr];
  const zeilen = db
    .prepare(
      `SELECT p.id, p.zeitpunkt, g.jahr, p.buchung_id, p.aktion, p.vorher_json, p.nachher_json, p.begruendung
       FROM aenderungsprotokoll p JOIN geschaeftsjahr g ON g.id = p.geschaeftsjahr_id
       ${where} ORDER BY p.zeitpunkt DESC, p.id DESC`,
    )
    .all(...params) as Zeile[];
  return zeilen.map((z) => ({
    id: z.id,
    zeitpunkt: z.zeitpunkt,
    jahr: z.jahr,
    buchungId: z.buchung_id,
    aktion: z.aktion,
    vorher: z.vorher_json ? JSON.parse(z.vorher_json) : null,
    nachher: z.nachher_json ? JSON.parse(z.nachher_json) : null,
    begruendung: z.begruendung,
  }));
}
