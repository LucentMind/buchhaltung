import { StammdatenSchema, type Bundesland, type Stammdaten } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { ValidierungsFehler } from '../fehler';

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
  versteuerung: 'ist' | 'soll';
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
    versteuerung: r.versteuerung,
  };
}

/** Wechsel nur, solange im Jahr von `heute` keine Rechnung festgeschrieben und keine Voranmeldung übermittelt ist. */
export function versteuerungSperre(db: Db, heute: string): string | null {
  const jahr = heute.slice(0, 4);
  const rechnung = db.prepare(`SELECT 1 FROM rechnung WHERE status <> 'entwurf' AND art <> 'altposten' AND substr(rechnungsdatum, 1, 4) = ? LIMIT 1`).get(jahr);
  const ustva = db.prepare('SELECT 1 FROM ustva_abgabe WHERE jahr = ? LIMIT 1').get(Number(jahr));
  if (!rechnung && !ustva) return null;
  return `Für ${jahr} sind bereits ${rechnung ? 'Rechnungen festgeschrieben' : 'Voranmeldungen übermittelt'}; die Versteuerungsart lässt sich erst zum Jahreswechsel ändern`;
}

export function schreibeStammdaten(db: Db, eingabe: Stammdaten, heute: string = new Date().toISOString().slice(0, 10)): Stammdaten {
  const s = StammdatenSchema.parse(eingabe);
  if (s.versteuerung !== leseStammdaten(db).versteuerung) {
    const sperre = versteuerungSperre(db, heute);
    if (sperre) throw new ValidierungsFehler(sperre);
  }
  db.prepare(
    `UPDATE stammdaten SET firma = ?, rechtsform = ?, strasse = ?, hausnummer = ?, plz = ?, ort = ?, registergericht = ?,
       handelsregisternummer = ?, bundesland = ?, steuernummer = ?, finanzamt = ?, ust_id = ?, wirtschafts_id = ?, geschaeftsfuehrer = ?,
       gesellschafter = ?, steuerliche_beratung = ?, angaben_unter_bilanz = ?, versteuerung = ?, geaendert_am = ? WHERE id = 1`,
  ).run(
    s.firma, s.rechtsform, s.strasse, s.hausnummer, s.plz, s.ort, s.registergericht, s.handelsregisternummer, s.bundesland, s.steuernummer,
    s.finanzamt, s.ustId, s.wirtschaftsId, s.geschaeftsfuehrer, s.gesellschafter, s.steuerlicheBeratung ? 1 : 0, s.angabenUnterBilanz, s.versteuerung,
    new Date().toISOString(),
  );
  return leseStammdaten(db);
}
