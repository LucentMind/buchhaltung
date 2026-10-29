import { istGuvKonto, type Cent, type KontoSaldo, type KontoTyp } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { NichtGefundenFehler } from '../fehler';

export interface SaldenlisteZeile {
  konto: string;
  name: string;
  typ: KontoTyp;
  ebCent: Cent;
  sollCent: Cent;
  habenCent: Cent;
  saldoCent: Cent;
}

export interface KontenblattZeile {
  buchungId: number;
  datum: string;
  belegnummer: string;
  text: string;
  sollCent: Cent;
  habenCent: Cent;
  laufendCent: Cent;
}

export interface Kontenblatt {
  konto: string;
  name: string;
  typ: KontoTyp;
  ebCent: Cent;
  zeilen: KontenblattZeile[];
  schlussCent: Cent;
}

interface KontoRow {
  nummer: string;
  name: string;
  typ: KontoTyp;
}

function holeKonto(db: Db, nummer: string): KontoRow {
  const k = db.prepare('SELECT nummer, name, typ FROM konto WHERE nummer = ?').get(nummer) as KontoRow | undefined;
  if (!k) throw new NichtGefundenFehler(`Konto ${nummer}`);
  return k;
}

const SALDO_AUSDRUCK = `COALESCE(SUM(CASE z.seite WHEN 'soll' THEN z.betrag_cent ELSE -z.betrag_cent END), 0)`;

export interface SaldoOptionen {
  /** Buchungen dieses Abschlussschritts im genannten Jahr werden nicht mitgezählt (Soll-Berechnung des Schritts). */
  ohneSchrittImJahr?: { schritt: string; jahr: number };
}

/** Saldo eines Kontos zum Stichtag (inklusive). Soll positiv, Haben negativ. */
export function saldoBis(db: Db, kontoNummer: string, bisDatum: string, optionen: SaldoOptionen = {}): Cent {
  const k = holeKonto(db, kontoNummer);
  const von = istGuvKonto(k.typ) ? `${bisDatum.slice(0, 4)}-01-01` : '0000-01-01';
  const ohne = optionen.ohneSchrittImJahr;
  const zusatz = ohne ? `AND NOT (COALESCE(b.abschluss_schritt, '') = ? AND b.datum LIKE ?)` : '';
  const params: unknown[] = [kontoNummer, von, bisDatum];
  if (ohne) params.push(ohne.schritt, `${ohne.jahr}-%`);
  const r = db
    .prepare(
      `SELECT ${SALDO_AUSDRUCK} AS saldo
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id JOIN konto k ON k.id = z.konto_id
       WHERE k.nummer = ? AND b.datum >= ? AND b.datum <= ? ${zusatz}`,
    )
    .get(...params) as { saldo: number };
  return r.saldo;
}

/** Jahresbewegung eines Kontos (Soll positiv) im Geschäftsjahr, ohne die Buchungen der genannten Abschlussschritte. */
export function jahresbewegungOhne(db: Db, kontoNummer: string, jahr: number, ohneSchritte: string[]): Cent {
  const platzhalter = ohneSchritte.map(() => '?').join(', ');
  const r = db
    .prepare(
      `SELECT ${SALDO_AUSDRUCK} AS saldo
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id
       JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id JOIN konto k ON k.id = z.konto_id
       WHERE k.nummer = ? AND g.jahr = ? AND COALESCE(b.abschluss_schritt, '') NOT IN (${platzhalter})`,
    )
    .get(kontoNummer, jahr, ...ohneSchritte) as { saldo: number };
  return r.saldo;
}

export function saldenliste(db: Db, jahr: number): SaldenlisteZeile[] {
  const konten = db.prepare('SELECT nummer, name, typ FROM konto ORDER BY nummer').all() as KontoRow[];
  const bewegung = new Map<string, { soll: number; haben: number }>();
  for (const r of db
    .prepare(
      `SELECT k.nummer,
              COALESCE(SUM(CASE WHEN z.seite = 'soll' THEN z.betrag_cent ELSE 0 END), 0) AS soll,
              COALESCE(SUM(CASE WHEN z.seite = 'haben' THEN z.betrag_cent ELSE 0 END), 0) AS haben
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id
       JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id JOIN konto k ON k.id = z.konto_id
       WHERE g.jahr = ? GROUP BY k.nummer`,
    )
    .all(jahr) as { nummer: string; soll: number; haben: number }[]) {
    bewegung.set(r.nummer, { soll: r.soll, haben: r.haben });
  }
  const vortrag = new Map<string, number>();
  for (const r of db
    .prepare(
      `SELECT k.nummer, ${SALDO_AUSDRUCK} AS saldo
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id
       JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id JOIN konto k ON k.id = z.konto_id
       WHERE g.jahr < ? GROUP BY k.nummer`,
    )
    .all(jahr) as { nummer: string; saldo: number }[]) {
    vortrag.set(r.nummer, r.saldo);
  }
  return konten
    .map((k) => {
      const eb = istGuvKonto(k.typ) ? 0 : (vortrag.get(k.nummer) ?? 0);
      const b = bewegung.get(k.nummer) ?? { soll: 0, haben: 0 };
      return { konto: k.nummer, name: k.name, typ: k.typ, ebCent: eb, sollCent: b.soll, habenCent: b.haben, saldoCent: eb + b.soll - b.haben };
    })
    .filter((z) => z.ebCent !== 0 || z.sollCent !== 0 || z.habenCent !== 0);
}

export function kontenblatt(db: Db, kontoNummer: string, jahr: number): Kontenblatt {
  const k = holeKonto(db, kontoNummer);
  const ebCent = istGuvKonto(k.typ) ? 0 : saldoBis(db, kontoNummer, `${jahr - 1}-12-31`);
  const rows = db
    .prepare(
      `SELECT b.id AS buchung_id, b.datum, b.belegnummer, b.text, z.seite, z.betrag_cent
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id
       JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id JOIN konto k ON k.id = z.konto_id
       WHERE k.nummer = ? AND g.jahr = ? ORDER BY b.datum, b.belegnummer, b.id, z.id`,
    )
    .all(kontoNummer, jahr) as { buchung_id: number; datum: string; belegnummer: string; text: string; seite: 'soll' | 'haben'; betrag_cent: number }[];
  let laufend = ebCent;
  const zeilen = rows.map((r) => {
    const sollCent = r.seite === 'soll' ? r.betrag_cent : 0;
    const habenCent = r.seite === 'haben' ? r.betrag_cent : 0;
    laufend += sollCent - habenCent;
    return { buchungId: r.buchung_id, datum: r.datum, belegnummer: r.belegnummer, text: r.text, sollCent, habenCent, laufendCent: laufend };
  });
  return { konto: k.nummer, name: k.name, typ: k.typ, ebCent, zeilen, schlussCent: laufend };
}

export function kontostaende(db: Db, bisDatum: string, konten: string[] = ['1200', '1000']): { konto: string; name: string; saldoCent: Cent }[] {
  return konten.map((nummer) => {
    const k = holeKonto(db, nummer);
    return { konto: nummer, name: k.name, saldoCent: saldoBis(db, nummer, bisDatum) };
  });
}

const OHNE_ERGEBNISBUCHUNG = `COALESCE(b.abschluss_schritt, '') <> 'ergebnis'`;

/** GuV-Konten des Jahres mit Saldo ≠ 0, ohne die Ergebnisbuchung des Abschlusses. */
export function guvSalden(db: Db, jahr: number): KontoSaldo[] {
  return db
    .prepare(
      `SELECT k.nummer AS konto, k.name, k.typ, ${SALDO_AUSDRUCK} AS saldoCent
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id
       JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id JOIN konto k ON k.id = z.konto_id
       WHERE g.jahr = ? AND k.typ IN ('aufwand', 'ertrag') AND ${OHNE_ERGEBNISBUCHUNG}
       GROUP BY k.nummer, k.name, k.typ HAVING saldoCent <> 0 ORDER BY k.nummer`,
    )
    .all(jahr) as KontoSaldo[];
}

/** Jahresergebnis = Ertrag minus Aufwand (Gewinn positiv), ohne Ergebnisbuchung. */
export function jahresergebnis(db: Db, jahr: number): Cent {
  return guvSalden(db, jahr).reduce((s, z) => s - z.saldoCent, 0);
}

/** Kumulierte Salden aller Bilanzkonten (inklusive Steuer- und Ergebniskonten) bis zum Stichtag, nur Saldo ≠ 0. */
export function bilanzSalden(db: Db, stichtag: string): KontoSaldo[] {
  return db
    .prepare(
      `SELECT k.nummer AS konto, k.name, k.typ, ${SALDO_AUSDRUCK} AS saldoCent
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id JOIN konto k ON k.id = z.konto_id
       WHERE b.datum <= ? AND k.typ NOT IN ('aufwand', 'ertrag')
       GROUP BY k.nummer, k.name, k.typ HAVING saldoCent <> 0 ORDER BY k.nummer`,
    )
    .all(stichtag) as KontoSaldo[];
}
