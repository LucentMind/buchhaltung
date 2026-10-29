import { UST_KONTEN, bilanzGliederung, guvGliederung, type AnteilJeSatz, type Bilanz, type Cent, type Guv, type KontoSaldo, type RechnungSatz, type UstWerte } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { bilanzSalden, guvSalden, jahresergebnis, saldoBis } from './salden';

export function bilanz(db: Db, jahr: number): Bilanz {
  const stichtag = `${jahr}-12-31`;
  return bilanzGliederung(bilanzSalden(db, stichtag), jahresergebnis(db, jahr), stichtag);
}

export function guv(db: Db, jahr: number): Guv {
  return guvGliederung(guvSalden(db, jahr), jahr);
}

export interface UstUmsatz {
  code: 'UST19' | 'UST7' | 'FREI';
  satzProzent: number;
  nettoCent: Cent;
  steuerCent: Cent;
}

export interface ReverseChargeSumme {
  nettoCent: Cent;
  steuerCent: Cent;
}

export interface UstUebersicht {
  jahr: number;
  umsaetze: UstUmsatz[];
  umsatzsteuerCent: Cent;
  vorsteuerCent: Cent;
  /** Umsatzsteuer aus innergemeinschaftlichem Erwerb (1774); in umsatzsteuerCent enthalten, die Vorsteuer daraus (1574) in vorsteuerCent */
  igErwerbSteuerCent: Cent;
  /** Reverse Charge nach § 13b: Netto aus den Zeilen mit dem Schlüssel, Steuer aus den zugehörigen 1787-Zeilen; in umsatzsteuerCent und vorsteuerCent enthalten */
  reverseCharge: { eu: ReverseChargeSumme; drittland: ReverseChargeSumme };
  /** Soll-Bewegung auf 1780 und 1781 */
  vorauszahlungenCent: Cent;
  /** positiv = Zahllast, negativ = Erstattung */
  zahllastCent: Cent;
  /** Saldo 1790 zum 31.12. (Haben = Verbindlichkeit gegenüber dem Finanzamt) */
  verrechnetCent: Cent;
  /** Salden der Umsatzsteuer-Konten zum 31.12. (nach einer Verrechnung nur noch 1790) */
  konten: KontoSaldo[];
}

/** Bewegung eines Kontos im Zeitraum (Haben minus Soll) ohne die USt-Verrechnungsbuchung des Abschlusses. */
export function habenBewegungZeitraum(db: Db, konto: string, von: string, bis: string): Cent {
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(CASE z.seite WHEN 'haben' THEN z.betrag_cent ELSE -z.betrag_cent END), 0) AS haben
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id JOIN konto k ON k.id = z.konto_id
       WHERE b.datum >= ? AND b.datum <= ? AND k.nummer = ? AND COALESCE(b.abschluss_schritt, '') <> 'ust'`,
    )
    .get(von, bis, konto) as { haben: number };
  return r.haben;
}

/** Bewegung eines Kontos im Jahr (Haben minus Soll) ohne die USt-Verrechnungsbuchung des Abschlusses. */
export function habenBewegung(db: Db, konto: string, jahr: number): Cent {
  return habenBewegungZeitraum(db, konto, `${jahr}-01-01`, `${jahr}-12-31`);
}

/** Haben minus Soll der Netto-Zeilen (ohne Steuerzeilen) je Steuerschlüssel im Zeitraum. */
function nettoHabenJeSchluessel(db: Db, von: string, bis: string): Map<string, Cent> {
  const zeilen = db
    .prepare(
      `SELECT s.code, COALESCE(SUM(CASE z.seite WHEN 'haben' THEN z.betrag_cent ELSE -z.betrag_cent END), 0) AS netto
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id JOIN steuerschluessel s ON s.id = z.steuerschluessel_id
       WHERE b.datum >= ? AND b.datum <= ? AND z.erzeugt_durch_steuer = 0 GROUP BY s.code`,
    )
    .all(von, bis) as { code: string; netto: number }[];
  return new Map(zeilen.map((r) => [r.code, r.netto]));
}

/** Steuer auf 1787 aus den Buchungen eines Reverse-Charge-Schlüssels im Zeitraum (Kz 47/85 bzw. 847/853). */
function reverseChargeSteuer(db: Db, von: string, bis: string, code: 'RC19_EU' | 'RC19_DRITT'): Cent {
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(CASE t.seite WHEN 'haben' THEN t.betrag_cent ELSE -t.betrag_cent END), 0) AS n
       FROM buchungszeile t JOIN konto k ON k.id = t.konto_id JOIN buchung b ON b.id = t.buchung_id
       WHERE b.datum >= ? AND b.datum <= ? AND k.nummer = '1787' AND t.erzeugt_durch_steuer = 1
         AND EXISTS (SELECT 1 FROM buchungszeile z JOIN steuerschluessel s ON s.id = z.steuerschluessel_id WHERE z.buchung_id = t.buchung_id AND s.code = ?)`,
    )
    .get(von, bis, code) as { n: number };
  return r.n;
}

/**
 * Ist-Versteuerung: Bemessungsgrundlage aus Rechnungen nach Zahlungsdatum. Zählt Zahlungen und deren Storno sowie
 * Verrechnungen mit eigener Ist-Umbuchung (Guthaben); Verrechnungen zwischen Korrektur und Ursprung bleiben außen vor.
 */
export function istBemessung(db: Db, von: string, bis: string): Map<RechnungSatz, Cent> {
  const rows = db
    .prepare(`SELECT z.netto_json FROM zahlung_zuordnung z JOIN rechnung r ON r.id = z.rechnung_id
              WHERE r.versteuerung = 'ist' AND z.datum >= ? AND z.datum <= ?
                AND (z.art IN ('zahlung', 'zahlung_storno') OR (z.art = 'verrechnung' AND z.aus_guthaben = 1))`)
    .all(von, bis) as { netto_json: string }[];
  const m = new Map<RechnungSatz, Cent>();
  for (const r of rows) for (const a of JSON.parse(r.netto_json) as AnteilJeSatz[]) m.set(a.satz, (m.get(a.satz) ?? 0) + a.nettoCent);
  return m;
}

/** Umsatzsteuer-Werte eines Zeitraums; Jahreserklärung und Voranmeldung rechnen damit (Summe der Zeiträume = Jahr). */
export function ustWerte(db: Db, von: string, bis: string): UstWerte {
  const haben = (konto: string) => habenBewegungZeitraum(db, konto, von, bis);
  const netto = nettoHabenJeSchluessel(db, von, bis);
  const n = (code: string) => netto.get(code) ?? 0;
  const minus = (cent: Cent): Cent => 0 - cent; // vermeidet -0, damit Summen von Zeiträumen exakt dem Jahr entsprechen
  const rcEu = reverseChargeSteuer(db, von, bis, 'RC19_EU');
  const rcDritt = reverseChargeSteuer(db, von, bis, 'RC19_DRITT');
  const ist = istBemessung(db, von, bis);
  return {
    umsatz19Cent: n('UST19') + (ist.get(19) ?? 0),
    umsatz7Cent: n('UST7') + (ist.get(7) ?? 0),
    freiCent: n('FREI'),
    igErwerbCent: minus(n('IGE19')),
    igErwerbSteuerCent: haben('1774'),
    rcEuCent: minus(n('RC19_EU')),
    rcDrittCent: minus(n('RC19_DRITT')),
    rcEuSteuerGebuchtCent: rcEu,
    rcDrittSteuerGebuchtCent: rcDritt,
    rcSteuerGebuchtCent: haben('1787'),
    ust19GebuchtCent: haben('1776') + haben('1770'),
    ust7GebuchtCent: haben('1771'),
    vorsteuerCent: minus(haben('1571') + haben('1575') + haben('1576')),
    vorsteuerIgCent: minus(haben('1574')),
    vorsteuer13bCent: minus(haben('1577')),
    vorauszahlungenCent: minus(haben('1780') + haben('1781')),
  };
}

export function ustUebersicht(db: Db, jahr: number): UstUebersicht {
  const w = ustWerte(db, `${jahr}-01-01`, `${jahr}-12-31`);
  const umsaetze: UstUmsatz[] = [
    { code: 'UST19', satzProzent: 19, nettoCent: w.umsatz19Cent, steuerCent: habenBewegung(db, '1776', jahr) },
    { code: 'UST7', satzProzent: 7, nettoCent: w.umsatz7Cent, steuerCent: w.ust7GebuchtCent },
    { code: 'FREI', satzProzent: 0, nettoCent: w.freiCent, steuerCent: 0 },
  ];
  const umsatzsteuerCent = w.ust19GebuchtCent + w.ust7GebuchtCent + w.igErwerbSteuerCent + w.rcSteuerGebuchtCent;
  const vorsteuerCent = w.vorsteuerCent + w.vorsteuerIgCent + w.vorsteuer13bCent;
  const stichtag = `${jahr}-12-31`;
  return {
    jahr,
    umsaetze,
    umsatzsteuerCent,
    vorsteuerCent,
    igErwerbSteuerCent: w.igErwerbSteuerCent,
    reverseCharge: { eu: { nettoCent: w.rcEuCent, steuerCent: w.rcEuSteuerGebuchtCent }, drittland: { nettoCent: w.rcDrittCent, steuerCent: w.rcDrittSteuerGebuchtCent } },
    vorauszahlungenCent: w.vorauszahlungenCent,
    zahllastCent: umsatzsteuerCent - vorsteuerCent - w.vorauszahlungenCent,
    verrechnetCent: saldoBis(db, '1790', stichtag),
    konten: bilanzSalden(db, stichtag).filter((k) => UST_KONTEN.includes(k.konto)),
  };
}
