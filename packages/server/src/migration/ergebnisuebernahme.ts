import type { Buchung, Cent, GeschaeftsjahrStatus } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import type { Abschluss } from '../dienste/abschluss';
import { jahresergebnis } from '../dienste/salden';

export interface UebernahmeJahr {
  jahr: number;
  status: GeschaeftsjahrStatus;
  ergebnisCent: Cent;
}

/**
 * Jahre aus der Excel-Migration, denen Ergebnisbuchung und Verwendung fehlen: nicht offen,
 * mindestens eine Buchung, ausschließlich herkunft = migration, keine Buchung mit Schritt ergebnis.
 */
export function betroffeneJahre(db: Db): UebernahmeJahr[] {
  const rows = db
    .prepare(
      `SELECT g.jahr, g.status FROM geschaeftsjahr g
       WHERE g.status <> 'offen'
         AND EXISTS (SELECT 1 FROM buchung b WHERE b.geschaeftsjahr_id = g.id)
         AND NOT EXISTS (SELECT 1 FROM buchung b WHERE b.geschaeftsjahr_id = g.id AND b.herkunft <> 'migration')
         AND NOT EXISTS (SELECT 1 FROM buchung b WHERE b.geschaeftsjahr_id = g.id AND b.abschluss_schritt = 'ergebnis')
       ORDER BY g.jahr`,
    )
    .all() as { jahr: number; status: GeschaeftsjahrStatus }[];
  return rows.map((r) => ({ jahr: r.jahr, status: r.status, ergebnisCent: jahresergebnis(db, r.jahr) }));
}

/** Bucht für jedes betroffene Jahr aufsteigend Ergebnis (31.12.) und Verwendung (01.01. Folgejahr); wiederholbar, bucht nie doppelt. */
export function ergebnisUebernehmen(db: Db, abschluss: Abschluss): { jahre: number[]; buchungen: Buchung[] } {
  const jahre: number[] = [];
  const buchungen: Buchung[] = [];
  db.transaction(() => {
    for (const j of betroffeneJahre(db)) {
      buchungen.push(...abschluss.uebernehmenMigriert(j.jahr));
      jahre.push(j.jahr);
    }
  })();
  return { jahre, buchungen };
}
