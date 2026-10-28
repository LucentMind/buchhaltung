import { ELSTER_2025 } from './2025';
import type { ElsterTabelle } from './typen';

const ungeprueft = <K extends keyof ElsterTabelle>(k: K) => ({ ...ELSTER_2025[k], geprueft: false });

/**
 * Veranlagungsjahr 2024 nach den Übertragungsprotokollen USt/KSt/GewSt 2024 (Mein ELSTER, 2026-10-28). Die Umsatzsteuer
 * hat 2024 andere Abschnittsbuchstaben und eine Zeile weniger in der Berechnung; im Protokoll nicht vorkommende Zeilen
 * sind ungeprüft.
 */
export const ELSTER_2024: ElsterTabelle = {
  ...ELSTER_2025,
  'ust.umsatz19': { ...ELSTER_2025['ust.umsatz19'], seite: 'C. Steuerpflichtige Lieferungen, sonstige Leistungen und unentgeltliche Wertabgaben' },
  'ust.umsatz7': { ...ELSTER_2025['ust.umsatz7'], seite: 'C. Steuerpflichtige Lieferungen, sonstige Leistungen und unentgeltliche Wertabgaben' },
  'ust.igErwerb19': { ...ELSTER_2025['ust.igErwerb19'], seite: 'Innergemeinschaftliche Erwerbe', zeile: null, geprueft: false },
  'ust.vorsteuer': { ...ELSTER_2025['ust.vorsteuer'], seite: 'J. Abziehbare Vorsteuerbeträge' },
  'ust.vorsteuerIgErwerb': { ...ELSTER_2025['ust.vorsteuerIgErwerb'], seite: 'J. Abziehbare Vorsteuerbeträge', geprueft: false },
  'ust.vorsteuer13b': { ...ELSTER_2025['ust.vorsteuer13b'], seite: 'J. Abziehbare Vorsteuerbeträge' },
  'ust.vorauszahlungen': { ...ELSTER_2025['ust.vorauszahlungen'], seite: 'L. Berechnung der zu entrichtenden Umsatzsteuer', zeile: '118' },
  'ust.verbleibend': { ...ELSTER_2025['ust.verbleibend'], seite: 'L. Berechnung der zu entrichtenden Umsatzsteuer', zeile: '119' },
  'kst.kst': ungeprueft('kst.kst'),
  'kst.solz': ungeprueft('kst.solz'),
  'kst.gewst': ungeprueft('kst.gewst'),
  'kst.gesamtbetrag': { ...ELSTER_2025['kst.gesamtbetrag'], geprueft: true },
  'kst.verlustvortragAnfang': ungeprueft('kst.verlustvortragAnfang'),
  'kst.verlustNegativ': { ...ELSTER_2025['kst.verlustNegativ'], geprueft: true },
  'kst.verlustabzug': ungeprueft('kst.verlustabzug'),
  'kst.verlustvortragEnde': { ...ELSTER_2025['kst.verlustvortragEnde'], geprueft: true },
  'gewst.verlustvortragAnfang': ungeprueft('gewst.verlustvortragAnfang'),
};
