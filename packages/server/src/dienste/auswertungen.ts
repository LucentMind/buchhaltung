import { bilanzGliederung, guvGliederung, type Bilanz, type Cent, type Guv, type KontoSaldo } from '@buchhaltung/shared';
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
  vorauszahlungenCent: Cent;
  /** positiv = Zahllast, negativ = Erstattung */
  zahllastCent: Cent;
  /** Saldo 1790 zum 31.12. (Haben = Verbindlichkeit gegenüber dem Finanzamt) */
  verrechnetCent: Cent;
  /** Salden der Umsatzsteuer-Konten zum 31.12. (nach einer Verrechnung nur noch 1790) */
  konten: KontoSaldo[];
}

export const UST_KONTEN = ['1571', '1574', '1575', '1576', '1577', '1770', '1771', '1774', '1776', '1780', '1787', '1789', '1790'];

/** Bewegung eines Kontos im Jahr (Haben minus Soll) ohne die USt-Verrechnungsbuchung des Abschlusses. */
export function habenBewegung(db: Db, konto: string, jahr: number): Cent {
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(CASE z.seite WHEN 'haben' THEN z.betrag_cent ELSE -z.betrag_cent END), 0) AS haben
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id
       JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id JOIN konto k ON k.id = z.konto_id
       WHERE g.jahr = ? AND k.nummer = ? AND COALESCE(b.abschluss_schritt, '') <> 'ust'`,
    )
    .get(jahr, konto) as { haben: number };
  return r.haben;
}

/** Soll minus Haben der Netto-Zeilen eines selbstberechnenden Schlüssels im Jahr (Bemessungsgrundlage von Erwerb und Reverse Charge). */
export function nettoSollJeSchluessel(db: Db, jahr: number, code: 'RC19_EU' | 'RC19_DRITT' | 'IGE19'): Cent {
  const netto = db
    .prepare(
      `SELECT COALESCE(SUM(CASE z.seite WHEN 'soll' THEN z.betrag_cent ELSE -z.betrag_cent END), 0) AS n
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id
       JOIN steuerschluessel s ON s.id = z.steuerschluessel_id
       WHERE g.jahr = ? AND z.erzeugt_durch_steuer = 0 AND s.code = ?`,
    )
    .get(jahr, code) as { n: number };
  return netto.n;
}

/** Netto und Steuer der Buchungen eines Reverse-Charge-Schlüssels im Jahr. */
function reverseChargeSumme(db: Db, jahr: number, code: 'RC19_EU' | 'RC19_DRITT'): ReverseChargeSumme {
  const steuer = db
    .prepare(
      `SELECT COALESCE(SUM(CASE t.seite WHEN 'haben' THEN t.betrag_cent ELSE -t.betrag_cent END), 0) AS n
       FROM buchungszeile t JOIN konto k ON k.id = t.konto_id JOIN buchung b ON b.id = t.buchung_id JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id
       WHERE g.jahr = ? AND k.nummer = '1787' AND t.erzeugt_durch_steuer = 1
         AND EXISTS (SELECT 1 FROM buchungszeile z JOIN steuerschluessel s ON s.id = z.steuerschluessel_id WHERE z.buchung_id = t.buchung_id AND s.code = ?)`,
    )
    .get(jahr, code) as { n: number };
  return { nettoCent: nettoSollJeSchluessel(db, jahr, code), steuerCent: steuer.n };
}

export function ustUebersicht(db: Db, jahr: number): UstUebersicht {
  const netto = new Map<string, Cent>();
  for (const r of db
    .prepare(
      `SELECT s.code, COALESCE(SUM(CASE z.seite WHEN 'haben' THEN z.betrag_cent ELSE -z.betrag_cent END), 0) AS netto
       FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id
       JOIN steuerschluessel s ON s.id = z.steuerschluessel_id
       WHERE g.jahr = ? AND z.erzeugt_durch_steuer = 0 AND s.code IN ('UST19', 'UST7', 'FREI') GROUP BY s.code`,
    )
    .all(jahr) as { code: string; netto: number }[]) {
    netto.set(r.code, r.netto);
  }
  const ust19 = habenBewegung(db, '1776', jahr);
  const ust7 = habenBewegung(db, '1771', jahr);
  const ustAlt = habenBewegung(db, '1770', jahr);
  const igErwerb = habenBewegung(db, '1774', jahr);
  const rc = habenBewegung(db, '1787', jahr);
  const umsaetze: UstUmsatz[] = [
    { code: 'UST19', satzProzent: 19, nettoCent: netto.get('UST19') ?? 0, steuerCent: ust19 },
    { code: 'UST7', satzProzent: 7, nettoCent: netto.get('UST7') ?? 0, steuerCent: ust7 },
    { code: 'FREI', satzProzent: 0, nettoCent: netto.get('FREI') ?? 0, steuerCent: 0 },
  ];
  const umsatzsteuerCent = ust19 + ust7 + ustAlt + igErwerb + rc;
  const vorsteuerCent = -(habenBewegung(db, '1576', jahr) + habenBewegung(db, '1571', jahr) + habenBewegung(db, '1575', jahr) + habenBewegung(db, '1574', jahr) + habenBewegung(db, '1577', jahr));
  const vorauszahlungenCent = -habenBewegung(db, '1780', jahr);
  const stichtag = `${jahr}-12-31`;
  const konten = bilanzSalden(db, stichtag).filter((k) => UST_KONTEN.includes(k.konto));
  return {
    jahr,
    umsaetze,
    umsatzsteuerCent,
    vorsteuerCent,
    igErwerbSteuerCent: igErwerb,
    reverseCharge: { eu: reverseChargeSumme(db, jahr, 'RC19_EU'), drittland: reverseChargeSumme(db, jahr, 'RC19_DRITT') },
    vorauszahlungenCent,
    zahllastCent: umsatzsteuerCent - vorsteuerCent - vorauszahlungenCent,
    verrechnetCent: saldoBis(db, '1790', stichtag),
    konten,
  };
}
