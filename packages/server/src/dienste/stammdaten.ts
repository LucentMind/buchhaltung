import { StammdatenSchema, type Bundesland, type Stammdaten } from '@buchhaltung/shared';
import type { Db } from '../db/connect';

interface Row {
  firma: string;
  rechtsform: 'GmbH';
  strasse: string;
  hausnummer: string;
  plz: string;
  ort: string;
  registergericht: string;
  handelsregisternummer: string;
  bundesland: Bundesland;
  steuernummer: string;
  finanzamt: string;
  ust_id: string;
  wirtschafts_id: string;
  geschaeftsfuehrer: string;
  gesellschafter: string;
  steuerliche_beratung: 0 | 1;
  angaben_unter_bilanz: string;
}

export function leseStammdaten(db: Db): Stammdaten {
  const r = db.prepare('SELECT * FROM stammdaten WHERE id = 1').get() as Row | undefined;
  if (!r) throw new Error('Stammdaten fehlen (Migration 0004 nicht angewendet)');
  return {
    firma: r.firma,
    rechtsform: r.rechtsform,
    strasse: r.strasse,
    hausnummer: r.hausnummer,
    plz: r.plz,
    ort: r.ort,
    registergericht: r.registergericht,
    handelsregisternummer: r.handelsregisternummer,
    bundesland: r.bundesland,
    steuernummer: r.steuernummer,
    finanzamt: r.finanzamt,
    ustId: r.ust_id,
    wirtschaftsId: r.wirtschafts_id,
    geschaeftsfuehrer: r.geschaeftsfuehrer,
    gesellschafter: r.gesellschafter,
    steuerlicheBeratung: r.steuerliche_beratung === 1,
    angabenUnterBilanz: r.angaben_unter_bilanz,
  };
}

export function schreibeStammdaten(db: Db, eingabe: Stammdaten): Stammdaten {
  const s = StammdatenSchema.parse(eingabe);
  db.prepare(
    `UPDATE stammdaten SET firma = ?, rechtsform = ?, strasse = ?, hausnummer = ?, plz = ?, ort = ?, registergericht = ?,
       handelsregisternummer = ?, bundesland = ?, steuernummer = ?, finanzamt = ?, ust_id = ?, wirtschafts_id = ?, geschaeftsfuehrer = ?,
       gesellschafter = ?, steuerliche_beratung = ?, angaben_unter_bilanz = ?, geaendert_am = ? WHERE id = 1`,
  ).run(
    s.firma, s.rechtsform, s.strasse, s.hausnummer, s.plz, s.ort, s.registergericht, s.handelsregisternummer, s.bundesland, s.steuernummer,
    s.finanzamt, s.ustId, s.wirtschaftsId, s.geschaeftsfuehrer, s.gesellschafter, s.steuerlicheBeratung ? 1 : 0, s.angabenUnterBilanz,
    new Date().toISOString(),
  );
  return leseStammdaten(db);
}
