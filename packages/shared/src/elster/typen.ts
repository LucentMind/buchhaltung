import type { Cent } from '../geld';

export type ElsterArt = 'ust' | 'kst' | 'gewst';
/** euro = volle Euro abgerundet (Bemessungsgrundlagen), euroCent = Euro mit zwei Nachkommastellen. */
export type ElsterFormat = 'euro' | 'euroCent';
/**
 * eintragen = in Mein ELSTER eintippen; pruefen = ELSTER rechnet oder überträgt den Wert selbst, nur vergleichen;
 * info = kein Eingabefeld, setzt das Finanzamt fest (nachrichtlich).
 */
export type ElsterAktion = 'eintragen' | 'pruefen' | 'info';

export interface ElsterZeile {
  /** Formular bzw. Anlage, wie sie die Navigation in Mein ELSTER nennt. */
  formular: string;
  /** Seite in der Navigation von Mein ELSTER; leer bei info. */
  seite: string;
  /** Zeilennummer in Mein ELSTER für das Jahr; null = nicht hinterlegt, Suche über die Bezeichnung. */
  zeile: string | null;
  /** Kennzahl des Papiervordrucks (nur Umsatzsteuer); Mein ELSTER zeigt Zeilen. */
  kennzahl: string | null;
  bezeichnung: string;
  format: ElsterFormat;
  aktion: ElsterAktion;
  /** true = Seite und Zeile in Mein ELSTER gesehen oder vom Auftraggeber bestätigt; sonst zeigt die Oberfläche „ungeprüft“. */
  geprueft: boolean;
}

export const ELSTER_FELDER = [
  'ust.umsatz19', 'ust.umsatz7', 'ust.igLieferung', 'ust.igErwerb19', 'ust.rc13b', 'ust.rc13bSteuer', 'ust.rc13bDritt', 'ust.rc13bDrittSteuer',
  'ust.vorsteuer', 'ust.vorsteuerIgErwerb', 'ust.vorsteuer13b', 'ust.vorauszahlungen', 'ust.verbleibend',
  'ustva.umsatz19', 'ustva.umsatz7', 'ustva.igLieferung', 'ustva.igErwerb19', 'ustva.rcEu', 'ustva.rcEuSteuer', 'ustva.rcDritt', 'ustva.rcDrittSteuer',
  'ustva.vorsteuer', 'ustva.vorsteuerIgErwerb', 'ustva.vorsteuer13b', 'ustva.svzAbzug', 'ustva.verbleibend',
  'kst.jahresergebnis', 'kst.kst', 'kst.solz', 'kst.gewst', 'kst.einkuenfte', 'kst.gesamtbetrag',
  'kst.verlustvortragAnfang', 'kst.verlustNegativ', 'kst.verlustabzug', 'kst.zvE', 'kst.verlustvortragEnde',
  'gewst.gewinn', 'gewst.verlustvortragAnfang', 'gewst.verlustabzug', 'gewst.gewerbeertrag', 'gewst.messbetrag', 'gewst.verlustvortragEnde',
] as const;
export type ElsterFeldSchluessel = (typeof ELSTER_FELDER)[number];
export type ElsterTabelle = Record<ElsterFeldSchluessel, ElsterZeile>;

export interface AusfuellFeld extends ElsterZeile {
  schluessel: ElsterFeldSchluessel;
  wertCent: Cent;
  /** Wert, wie er in ELSTER eingetippt wird. */
  copy: string;
  herleitung: string;
}

export interface Ausfuellhilfe {
  art: ElsterArt;
  jahr: number;
  /** Jahr der verwendeten Zeilentabelle (Vorjahr, wenn für das Jahr keine hinterlegt ist). */
  tabellenJahr: number;
  /** So findet man das Formular in Mein ELSTER. */
  einstieg: string;
  warnungen: string[];
  felder: AusfuellFeld[];
  hinweis: string;
}
