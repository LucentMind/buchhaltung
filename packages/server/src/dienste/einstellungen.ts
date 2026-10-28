import { EinstellungenSchema, type Einstellungen } from '@buchhaltung/shared';
import type { Db } from '../db/connect';

const SCHLUESSEL: Record<keyof Einstellungen, string> = {
  hebesatzProzent: 'hebesatz_prozent',
  verlustvortragKstCent: 'verlustvortrag_kst_cent',
  verlustvortragGewstCent: 'verlustvortrag_gewst_cent',
  verlustvortragStandJahr: 'verlustvortrag_stand_jahr',
};

export function leseEinstellungen(db: Db): Einstellungen {
  const werte = new Map(
    (db.prepare('SELECT schluessel, wert FROM einstellung').all() as { schluessel: string; wert: string }[]).map((r) => [r.schluessel, r.wert]),
  );
  const roh: Record<string, unknown> = {};
  for (const [feld, schluessel] of Object.entries(SCHLUESSEL)) {
    const w = werte.get(schluessel);
    if (w === undefined) continue;
    roh[feld] = w === 'null' ? null : Number(w);
  }
  return EinstellungenSchema.parse(roh);
}

export function schreibeEinstellungen(db: Db, e: Einstellungen): Einstellungen {
  const upsert = db.prepare('INSERT OR REPLACE INTO einstellung (schluessel, wert) VALUES (?, ?)');
  db.transaction(() => {
    for (const [feld, schluessel] of Object.entries(SCHLUESSEL) as [keyof Einstellungen, string][]) {
      const wert = e[feld];
      upsert.run(schluessel, wert === null ? 'null' : String(wert));
    }
  })();
  return leseEinstellungen(db);
}
