import { FRIST_NAMEN, fristen, type FristArt } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { leseStammdaten } from './stammdaten';

export interface FristEintrag {
  jahr: number;
  art: FristArt;
  name: string;
  faelligAm: string;
  erledigtAm: string | null;
  notiz: string;
  ueberfaellig: boolean;
  hinweis: string | null;
}

const datumDe = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** Fristen aller Jahre, die nicht als Archivjahr importiert wurden, bis einschließlich des laufenden Jahres. */
export function fristenUebersicht(db: Db, heute: string): FristEintrag[] {
  const laufend = Number(heute.slice(0, 4));
  const jahre = (
    db
      .prepare(
        `SELECT g.jahr, g.ebilanz_exportiert_am FROM geschaeftsjahr g
         WHERE g.jahr <= ? AND NOT EXISTS (SELECT 1 FROM aenderungsprotokoll p WHERE p.geschaeftsjahr_id = g.id AND p.aktion = 'migriert')
         ORDER BY g.jahr`,
      )
      .all(laufend) as { jahr: number; ebilanz_exportiert_am: string | null }[]
  );
  if (!jahre.some((j) => j.jahr === laufend)) jahre.push({ jahr: laufend, ebilanz_exportiert_am: null });
  const beratung = leseStammdaten(db).steuerlicheBeratung;
  const status = new Map(
    (db.prepare('SELECT jahr, art, erledigt_am, notiz FROM frist_status').all() as { jahr: number; art: FristArt; erledigt_am: string | null; notiz: string }[]).map((s) => [`${s.jahr}:${s.art}`, s]),
  );
  return jahre.flatMap((j) =>
    fristen(j.jahr, beratung).map((f) => {
      const s = status.get(`${j.jahr}:${f.art}`);
      const erledigtAm = s?.erledigt_am ?? null;
      return {
        jahr: j.jahr,
        art: f.art,
        name: FRIST_NAMEN[f.art],
        faelligAm: f.datum,
        erledigtAm,
        notiz: s?.notiz ?? '',
        ueberfaellig: erledigtAm === null && f.datum < heute,
        hinweis: f.art === 'ebilanz' && j.ebilanz_exportiert_am ? `XBRL exportiert am ${datumDe(j.ebilanz_exportiert_am.slice(0, 10))}` : null,
      };
    }),
  );
}

export function setzeFristStatus(db: Db, jahr: number, art: FristArt, erledigtAm: string | null, notiz: string): void {
  db.prepare(
    `INSERT INTO frist_status (jahr, art, erledigt_am, notiz) VALUES (?, ?, ?, ?)
     ON CONFLICT(jahr, art) DO UPDATE SET erledigt_am = excluded.erledigt_am, notiz = excluded.notiz`,
  ).run(jahr, art, erledigtAm, notiz);
}
