export type KontoTyp = 'aktiv' | 'passiv' | 'aufwand' | 'ertrag' | 'steuer' | 'eigenkapital_ergebnis';

export interface KontoVorlage {
  nummer: string;
  name: string;
  typ: KontoTyp;
  /** Element der HGB-Kerntaxonomie; wird in Plan C gegen die Taxonomie 6.8/6.9 belegt. */
  taxonomiePosition: string | null;
  aktiv: boolean;
}

/** Sammelkonto, auf das der Abschluss die GuV-Konten schließt; zwischen den Jahren null, nie in der Bilanz. */
export const SAMMELKONTO_ERGEBNIS = '9990';
export const GEWINNVORTRAG_KONTO = '0860';
export const VERLUSTVORTRAG_KONTO = '0868';
/** Konten, die in der Bilanz gemeinsam als „Gewinn-/Verlustvortrag“ erscheinen. */
export const VORTRAGSKONTEN = ['0860', '0867', '0868'] as const;
/** Forderung an das Finanzamt, wenn die Vorauszahlungen die berechnete KSt bzw. den SolZ übersteigen (Abschlussschritt Rückstellung). */
export const KST_ERSTATTUNG_KONTO = '1549';
/** Forderung an die Gemeinde, wenn die Gewerbesteuer-Vorauszahlungen die berechnete GewSt übersteigen. */
export const GEWST_ERSTATTUNG_KONTO = '1540';

/** Vorsteuer- und Umsatzsteuerkonten, die die USt-Verrechnung zum 31.12. auf 1790 schließt.
 *  1575 (bis Migration 0005 für Vorsteuer 7 % genutzt) bleibt für bestehende Buchungen enthalten. */
export const UST_VERRECHNUNG_KONTEN = ['1571', '1574', '1575', '1576', '1577', '1770', '1771', '1774', '1776', '1780', '1781', '1787'] as const;
export const UST_VERRECHNUNG_ZIEL = '1790';
/** Alle Umsatzsteuer- und Vorsteuerkonten der USt-Übersicht: Verrechnungskonten, 1789 und das Ziel 1790. */
export const UST_KONTEN: readonly string[] = [...UST_VERRECHNUNG_KONTEN, '1789', UST_VERRECHNUNG_ZIEL];

export function istVortragskonto(nummer: string): boolean {
  return (VORTRAGSKONTEN as readonly string[]).includes(nummer);
}

const k = (nummer: string, name: string, typ: KontoTyp, aktiv = true): KontoVorlage => ({
  nummer,
  name,
  typ,
  taxonomiePosition: null,
  aktiv,
});

/** SKR03-Konten, die für eine kleine GmbH vorbelegt sind. Weitere können angelegt werden. */
export const SKR03_VORBELEGT: KontoVorlage[] = [
  k('0027', 'EDV-Software', 'aktiv'),
  k('0490', 'Sonstige Betriebs- und Geschäftsausstattung', 'aktiv'),
  k('0800', 'Gezeichnetes Kapital', 'passiv'),
  k('0860', 'Gewinnvortrag vor Verwendung', 'eigenkapital_ergebnis'),
  k('0867', 'Verlustvortrag vor Verwendung (Altkonto, Import)', 'eigenkapital_ergebnis', false),
  k('0868', 'Verlustvortrag vor Verwendung', 'eigenkapital_ergebnis'),
  k('0955', 'Steuerrückstellungen', 'passiv'),
  k('1000', 'Kasse', 'aktiv'),
  k('1200', 'Bank', 'aktiv'),
  k('1360', 'Geldtransit', 'aktiv'),
  k('1400', 'Forderungen aus Lieferungen und Leistungen', 'aktiv'),
  k('1540', 'Forderungen aus Gewerbesteuerüberzahlungen', 'aktiv'),
  k('1549', 'Körperschaftsteuerrückforderung', 'aktiv'),
  k('1571', 'Abziehbare Vorsteuer 7 %', 'steuer'),
  k('1574', 'Abziehbare Vorsteuer aus innergemeinschaftlichem Erwerb 19 %', 'steuer'),
  k('1575', 'Abziehbare Vorsteuer 16 %', 'steuer', false),
  k('1576', 'Abziehbare Vorsteuer 19 %', 'steuer'),
  k('1577', 'Abziehbare Vorsteuer nach § 13b UStG 19 %', 'steuer'),
  k('1600', 'Verbindlichkeiten aus Lieferungen und Leistungen', 'passiv'),
  k('1700', 'Sonstige Verbindlichkeiten', 'passiv'),
  k('1761', 'Umsatzsteuer nicht fällig 7 %', 'steuer'),
  k('1766', 'Umsatzsteuer nicht fällig 19 %', 'steuer'),
  k('1770', 'Umsatzsteuer (Altkonto, Import)', 'steuer'),
  k('1771', 'Umsatzsteuer 7 %', 'steuer'),
  k('1774', 'Umsatzsteuer aus innergemeinschaftlichem Erwerb 19 %', 'steuer'),
  k('1776', 'Umsatzsteuer 19 %', 'steuer'),
  k('1780', 'Umsatzsteuer-Vorauszahlungen', 'steuer'),
  k('1781', 'Umsatzsteuer-Vorauszahlungen 1/11', 'steuer'),
  k('1787', 'Umsatzsteuer nach § 13b UStG 19 %', 'steuer'),
  k('1789', 'Umsatzsteuer laufendes Jahr', 'steuer'),
  k('1790', 'Umsatzsteuer Vorjahr', 'steuer'),
  k('2200', 'Körperschaftsteuer', 'aufwand'),
  k('2208', 'Solidaritätszuschlag', 'aufwand'),
  k('2401', 'Forderungsverluste 7 % USt (übliche Höhe)', 'aufwand'),
  k('2406', 'Forderungsverluste 19 % USt (übliche Höhe)', 'aufwand'),
  k('4320', 'Gewerbesteuer', 'aufwand'),
  k('4360', 'Versicherungen', 'aufwand'),
  k('4380', 'Beiträge', 'aufwand'),
  k('4390', 'Sonstige Abgaben', 'aufwand'),
  k('4806', 'Wartungskosten für Hard- und Software', 'aufwand'),
  k('4830', 'Abschreibungen auf Sachanlagen', 'aufwand'),
  k('4840', 'Außerplanmäßige Abschreibungen auf Sachanlagen', 'aufwand'),
  k('4945', 'Fortbildungskosten', 'aufwand'),
  k('4950', 'Rechts- und Beratungskosten', 'aufwand'),
  k('4957', 'Abschluss- und Prüfungskosten', 'aufwand'),
  k('4970', 'Nebenkosten des Geldverkehrs', 'aufwand'),
  k('8125', 'Steuerfreie innergemeinschaftliche Lieferungen', 'ertrag'),
  k('8300', 'Erlöse 7 % USt', 'ertrag'),
  k('8400', 'Erlöse 19 % USt', 'ertrag'),
  k('9990', 'Jahresüberschuss/Jahresfehlbetrag (Abschluss-Sammelkonto)', 'eigenkapital_ergebnis'),
];

export function istGuvKonto(typ: KontoTyp): boolean {
  return typ === 'aufwand' || typ === 'ertrag';
}

/**
 * Grober Vorschlag für den Kontotyp anhand der SKR03-Kontenklasse, nur für Konten, die
 * ein Import neu anlegt. Der Benutzer prüft den Typ danach in den Einstellungen.
 */
export function kontoTypVorschlag(nummer: string): KontoTyp {
  const n = Number(nummer);
  if (!Number.isInteger(n) || n < 0 || n > 9999) return 'aktiv';
  if (n >= 0 && n <= 599) return 'aktiv';
  if (n >= 600 && n <= 999) return 'passiv';
  if (n >= 1000 && n <= 1569) return 'aktiv';
  if (n >= 1570 && n <= 1579) return 'steuer';
  if (n >= 1580 && n <= 1599) return 'aktiv';
  if (n >= 1760 && n <= 1769) return 'steuer';
  if (n >= 1600 && n <= 1759) return 'passiv';
  if (n >= 1770 && n <= 1799) return 'steuer';
  if (n >= 1800 && n <= 1999) return 'passiv';
  if (n >= 2600 && n <= 2799) return 'ertrag';
  if (n >= 2000 && n <= 4999) return 'aufwand';
  if (n >= 8000 && n <= 8999) return 'ertrag';
  return 'passiv';
}
