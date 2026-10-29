import { FRIST_NAMEN, fristen, svzFrist, ustvaFristen, zeitraumGrenzen, zeitraumName, type FristArt, type UstvaFristArt, type UstvaZeitraum } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { leseStammdaten } from './stammdaten';
import { leseAbgaben, leseUstvaEinstellung } from './ustva';

export interface FristEintrag {
  jahr: number;
  art: FristArt | UstvaFristArt;
  /** Nur bei Voranmeldungen: Zeitraum-Schlüssel wie bei ELSTER. */
  zeitraum: UstvaZeitraum | null;
  name: string;
  faelligAm: string;
  erledigtAm: string | null;
  notiz: string;
  ueberfaellig: boolean;
  hinweis: string | null;
  /** Seite, auf der die Frist erledigt wird; dann gibt es keinen Haken. */
  ziel: string | null;
}

const datumDe = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** Voranmeldungen, deren Zeitraum begonnen hat, und die Sondervorauszahlung; erledigt aus Übermittlung bzw. Buchung auf 1781. */
function ustvaEintraege(db: Db, jahr: number, heute: string): FristEintrag[] {
  const e = leseUstvaEinstellung(db, jahr);
  if (!e || e.zeitraum === 'keine') return [];
  const erste = new Map(leseAbgaben(db, jahr).filter((a) => a.version === 1).map((a) => [a.zeitraum, a.uebermitteltAm]));
  const eintraege: FristEintrag[] = ustvaFristen(jahr, e.zeitraum, e.dauerfrist)
    .filter((f) => zeitraumGrenzen(jahr, f.zeitraum).von <= heute)
    .map((f) => {
      const erledigtAm = erste.get(f.zeitraum) ?? null;
      return {
        jahr, art: 'ustva', zeitraum: f.zeitraum, name: `USt-Voranmeldung ${zeitraumName(f.zeitraum)}`, faelligAm: f.datum, erledigtAm, notiz: '',
        ueberfaellig: erledigtAm === null && f.datum < heute, hinweis: null, ziel: `/voranmeldung?jahr=${jahr}&zeitraum=${f.zeitraum}`,
      };
    });
  if (e.zeitraum === 'monat' && e.dauerfrist) {
    const datum = svzFrist(jahr);
    const r = db
      .prepare(
        `SELECT MIN(b.datum) AS datum FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id JOIN konto k ON k.id = z.konto_id
         WHERE k.nummer = '1781' AND z.seite = 'soll' AND b.datum >= ? AND b.datum <= ?`,
      )
      .get(`${jahr}-01-01`, `${jahr}-12-31`) as { datum: string | null };
    eintraege.unshift({
      jahr, art: 'ustva_svz', zeitraum: null, name: 'USt-Sondervorauszahlung', faelligAm: datum, erledigtAm: r.datum, notiz: '',
      ueberfaellig: r.datum === null && datum < heute, hinweis: 'mit dem Antrag auf Dauerfristverlängerung', ziel: `/voranmeldung?jahr=${jahr}`,
    });
  }
  return eintraege;
}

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
  return jahre.flatMap((j) => [
    ...fristen(j.jahr, beratung).map((f): FristEintrag => {
      const s = status.get(`${j.jahr}:${f.art}`);
      const erledigtAm = s?.erledigt_am ?? null;
      return {
        jahr: j.jahr,
        art: f.art,
        zeitraum: null,
        name: FRIST_NAMEN[f.art],
        faelligAm: f.datum,
        erledigtAm,
        notiz: s?.notiz ?? '',
        ueberfaellig: erledigtAm === null && f.datum < heute,
        hinweis: f.art === 'ebilanz' && j.ebilanz_exportiert_am ? `XBRL exportiert am ${datumDe(j.ebilanz_exportiert_am.slice(0, 10))}` : null,
        ziel: null,
      };
    }),
    ...ustvaEintraege(db, j.jahr, heute),
  ]);
}

export function setzeFristStatus(db: Db, jahr: number, art: FristArt, erledigtAm: string | null, notiz: string): void {
  db.prepare(
    `INSERT INTO frist_status (jahr, art, erledigt_am, notiz) VALUES (?, ?, ?, ?)
     ON CONFLICT(jahr, art) DO UPDATE SET erledigt_am = excluded.erledigt_am, notiz = excluded.notiz`,
  ).run(jahr, art, erledigtAm, notiz);
}
