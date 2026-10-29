import type { ElsterTabelle, ElsterZeile } from './typen';

const UST = 'Umsatzsteuererklärung';
const GK = 'Anlage GK';
const ZVE = 'Anlage ZVE';
const VERLUSTE = 'Anlage Verluste';
const GEWST = 'Gewerbesteuererklärung';
const USTVA = 'Umsatzsteuer-Voranmeldung';
const VA_LIEFERUNGEN = 'Lieferungen und sonstige Leistungen';
const VA_ERWERBE = 'Innergemeinschaftliche Erwerbe';
const VA_13B = 'Leistungsempfänger als Steuerschuldner (§ 13b UStG)';
const VA_VORSTEUER = 'Abziehbare Vorsteuerbeträge';
const VA_BERECHNUNG = 'Berechnung der Umsatzsteuer-Vorauszahlung';

const z = (formular: string, seite: string, zeile: string | null, bezeichnung: string, format: ElsterZeile['format'], aktion: ElsterZeile['aktion'], geprueft: boolean, kennzahl: string | null = null): ElsterZeile =>
  ({ formular, seite, zeile, kennzahl, bezeichnung, format, aktion, geprueft });

/** Kein Eingabefeld: das Finanzamt setzt den Wert fest; die App zeigt ihn zur Kontrolle des Bescheids. */
const info = (formular: string, bezeichnung: string, format: ElsterZeile['format']): ElsterZeile => z(formular, '', null, bezeichnung, format, 'info', true);

/**
 * Seiten und Zeilen in Mein ELSTER für das Veranlagungsjahr 2025. geprueft = true: im Übertragungsprotokoll der USt 2025
 * oder in den Entwürfen KSt/GewSt 2025 gesehen (Mein ELSTER, 2026-10-28). Jährlich gegen Mein ELSTER pflegen.
 */
export const ELSTER_2025: ElsterTabelle = {
  'ust.umsatz19': z(UST, 'B. Steuerpflichtige Lieferungen, sonstige Leistungen und unentgeltliche Wertabgaben', '22', 'Lieferungen und sonstige Leistungen zu 19 % (Bemessungsgrundlage; die Steuer rechnet ELSTER)', 'euro', 'eintragen', true, '177'),
  'ust.umsatz7': z(UST, 'B. Steuerpflichtige Lieferungen, sonstige Leistungen und unentgeltliche Wertabgaben', '25', 'Lieferungen und sonstige Leistungen zu 7 % (Bemessungsgrundlage)', 'euro', 'eintragen', true, '275'),
  'ust.igLieferung': z(UST, 'Steuerfreie Lieferungen und sonstige Leistungen', null, 'Innergemeinschaftliche Lieferungen an Abnehmer mit USt-IdNr. (§ 4 Nr. 1 Buchst. b UStG)', 'euro', 'eintragen', false, '741'),
  'ust.igErwerb19': z(UST, 'D. Innergemeinschaftliche Erwerbe', '51', 'Steuerpflichtige innergemeinschaftliche Erwerbe zum Steuersatz von 19 % (Bemessungsgrundlage)', 'euro', 'eintragen', true, '89'),
  'ust.rc13b': z(UST, 'Leistungsempfänger als Steuerschuldner (§ 13b UStG)', null, 'Sonstige Leistungen eines im übrigen Gemeinschaftsgebiet ansässigen Unternehmers (§ 13b Abs. 1 UStG), Bemessungsgrundlage', 'euro', 'eintragen', false, '846'),
  'ust.rc13bSteuer': z(UST, 'Leistungsempfänger als Steuerschuldner (§ 13b UStG)', null, 'Sonstige Leistungen nach § 13b Abs. 1 UStG, Steuer', 'euroCent', 'eintragen', false, '847'),
  'ust.rc13bDritt': z(UST, 'Leistungsempfänger als Steuerschuldner (§ 13b UStG)', null, 'Sonstige Leistungen eines im Ausland ansässigen Unternehmers (§ 13b Abs. 2 Nr. 1 UStG), Bemessungsgrundlage', 'euro', 'eintragen', false, '852'),
  'ust.rc13bDrittSteuer': z(UST, 'Leistungsempfänger als Steuerschuldner (§ 13b UStG)', null, 'Leistungen nach § 13b Abs. 2 Nr. 1 UStG, Steuer', 'euroCent', 'eintragen', false, '853'),
  'ust.vorsteuer': z(UST, 'I. Abziehbare Vorsteuerbeträge', '79', 'Vorsteuerbeträge aus Rechnungen von anderen Unternehmern (§ 15 Abs. 1 Satz 1 Nr. 1 UStG)', 'euroCent', 'eintragen', true, '320'),
  'ust.vorsteuerIgErwerb': z(UST, 'I. Abziehbare Vorsteuerbeträge', '80', 'Vorsteuerbeträge aus innergemeinschaftlichen Erwerben von Gegenständen (§ 15 Abs. 1 Satz 1 Nr. 3 UStG)', 'euroCent', 'eintragen', true, '761'),
  'ust.vorsteuer13b': z(UST, 'I. Abziehbare Vorsteuerbeträge', null, 'Vorsteuerbeträge aus Leistungen im Sinne des § 13b UStG (§ 15 Abs. 1 Satz 1 Nr. 4 UStG)', 'euroCent', 'eintragen', false, '467'),
  'ust.vorauszahlungen': z(UST, 'K. Berechnung der zu entrichtenden Umsatzsteuer', '119', 'Vorauszahlungssoll (einschließlich Sondervorauszahlung)', 'euroCent', 'eintragen', true),
  'ust.verbleibend': z(UST, 'K. Berechnung der zu entrichtenden Umsatzsteuer', '120', 'Noch an die Finanzkasse zu entrichten (Abschlusszahlung; negativ = Erstattung)', 'euroCent', 'pruefen', true),

  'ustva.umsatz19': z(USTVA, VA_LIEFERUNGEN, null, 'Steuerpflichtige Umsätze zum Steuersatz von 19 % (Bemessungsgrundlage; die Steuer rechnet ELSTER)', 'euro', 'eintragen', false, '81'),
  'ustva.umsatz7': z(USTVA, VA_LIEFERUNGEN, null, 'Steuerpflichtige Umsätze zum Steuersatz von 7 % (Bemessungsgrundlage)', 'euro', 'eintragen', false, '86'),
  'ustva.igLieferung': z(USTVA, VA_LIEFERUNGEN, null, 'Innergemeinschaftliche Lieferungen an Abnehmer mit USt-IdNr. (§ 4 Nr. 1 Buchst. b UStG)', 'euro', 'eintragen', false, '41'),
  'ustva.igErwerb19': z(USTVA, VA_ERWERBE, null, 'Steuerpflichtige innergemeinschaftliche Erwerbe zum Steuersatz von 19 % (Bemessungsgrundlage)', 'euro', 'eintragen', false, '89'),
  'ustva.rcEu': z(USTVA, VA_13B, null, 'Sonstige Leistungen eines im übrigen Gemeinschaftsgebiet ansässigen Unternehmers (§ 13b Abs. 1 UStG), Bemessungsgrundlage', 'euro', 'eintragen', false, '46'),
  'ustva.rcEuSteuer': z(USTVA, VA_13B, null, 'Steuer zu Kz 46', 'euroCent', 'eintragen', false, '47'),
  'ustva.rcDritt': z(USTVA, VA_13B, null, 'Andere Leistungen (§ 13b Abs. 2 Nr. 1, 4 bis 12 UStG), Bemessungsgrundlage', 'euro', 'eintragen', false, '84'),
  'ustva.rcDrittSteuer': z(USTVA, VA_13B, null, 'Steuer zu Kz 84', 'euroCent', 'eintragen', false, '85'),
  'ustva.vorsteuer': z(USTVA, VA_VORSTEUER, null, 'Vorsteuerbeträge aus Rechnungen von anderen Unternehmern (§ 15 Abs. 1 Satz 1 Nr. 1 UStG)', 'euroCent', 'eintragen', false, '66'),
  'ustva.vorsteuerIgErwerb': z(USTVA, VA_VORSTEUER, null, 'Vorsteuerbeträge aus dem innergemeinschaftlichen Erwerb von Gegenständen (§ 15 Abs. 1 Satz 1 Nr. 3 UStG)', 'euroCent', 'eintragen', false, '61'),
  'ustva.vorsteuer13b': z(USTVA, VA_VORSTEUER, null, 'Vorsteuerbeträge aus Leistungen im Sinne des § 13b UStG (§ 15 Abs. 1 Satz 1 Nr. 4 UStG)', 'euroCent', 'eintragen', false, '67'),
  'ustva.svzAbzug': z(USTVA, VA_BERECHNUNG, null, 'Abzug der festgesetzten Sondervorauszahlung für Dauerfristverlängerung (nur in der letzten Voranmeldung des Jahres)', 'euroCent', 'eintragen', false, '39'),
  'ustva.verbleibend': z(USTVA, VA_BERECHNUNG, null, 'Verbleibende Umsatzsteuer-Vorauszahlung (negativ = Überschuss)', 'euroCent', 'pruefen', false, '83'),

  'kst.jahresergebnis': z(GK, '2 - Bilanzielles Ergebnis', '11', 'Jahresüberschuss/-fehlbetrag laut Handels- oder Steuerbilanz', 'euroCent', 'eintragen', true),
  'kst.kst': z(GK, '3 - Außerbilanzielle Korrekturen', '81', 'Dazu: Körperschaftsteuer', 'euroCent', 'eintragen', true),
  'kst.solz': z(GK, '3 - Außerbilanzielle Korrekturen', '82', 'Dazu: Solidaritätszuschlag', 'euroCent', 'eintragen', true),
  'kst.gewst': z(GK, '3 - Außerbilanzielle Korrekturen', '84', 'Dazu: Gewerbesteuer ab Erhebungszeitraum 2008', 'euroCent', 'eintragen', true),
  'kst.einkuenfte': z(GK, '13 - Einkünfte aus Gewerbebetrieb', '300', 'Einkünfte aus Gewerbebetrieb (Übertrag in die Anlage ZVE)', 'euroCent', 'pruefen', true),
  'kst.gesamtbetrag': z(ZVE, '28 - Gesamtbetrag der Einkünfte', '53', 'Gesamtbetrag der Einkünfte', 'euroCent', 'pruefen', false),
  'kst.verlustvortragAnfang': z(VERLUSTE, '1 - Anfangsbestand', '11', 'Verbleibender Verlustvortrag zum Schluss des vorangegangenen Veranlagungszeitraums', 'euroCent', 'eintragen', true),
  'kst.verlustNegativ': z(VERLUSTE, '2 - Negativer Gesamtbetrag der Einkünfte', '19', 'Berücksichtigungsfähiger Verlust des laufenden Veranlagungszeitraums (ohne Minuszeichen)', 'euroCent', 'eintragen', false),
  'kst.verlustabzug': z(VERLUSTE, '3 - Positiver Gesamtbetrag der Einkünfte', '25', 'Verlustabzug bis 1 Mio. € (geht nach Zeile 56 der Anlage ZVE)', 'euroCent', 'eintragen', true),
  'kst.zvE': z(ZVE, '34 - Zu versteuerndes Einkommen', '70', 'Zu versteuerndes Einkommen', 'euro', 'pruefen', true),
  'kst.verlustvortragEnde': z(VERLUSTE, '4 - Endbestand', '28', 'Verbleibender Verlustvortrag zum Schluss des Veranlagungszeitraums', 'euroCent', 'pruefen', false),

  'gewst.gewinn': z(GEWST, '6 - Gewinn aus Gewerbebetrieb', '39', 'Gewinn aus Gewerbebetrieb vor Anwendung des § 7 Satz 4 GewStG', 'euroCent', 'eintragen', true),
  'gewst.verlustvortragAnfang': z(GEWST, '21 - Im vorangegangenen Erhebungszeitraum gesondert festgestellte Besteuerungsgrundlagen', '148', 'Zum Schluss des Vorjahres gesondert festgestellter vortragsfähiger Gewerbeverlust', 'euroCent', 'eintragen', true),
  'gewst.verlustabzug': info(GEWST, 'Abzug des Gewerbeverlusts (§ 10a GewStG)', 'euroCent'),
  'gewst.gewerbeertrag': info(GEWST, 'Gewerbeertrag, abgerundet auf volle 100 €', 'euro'),
  'gewst.messbetrag': info(GEWST, 'Steuermessbetrag 3,5 %', 'euroCent'),
  'gewst.verlustvortragEnde': info(GEWST, 'Verbleibender Gewerbeverlust zum 31.12. (Feststellung nach § 10a GewStG)', 'euroCent'),
};
