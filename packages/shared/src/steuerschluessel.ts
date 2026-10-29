export type SteuerschluesselCode = 'VST19' | 'VST7' | 'UST19' | 'UST7' | 'UST19_NF' | 'UST7_NF' | 'FREI' | 'KEIN' | 'RC19_EU' | 'RC19_DRITT' | 'IGE19';

export interface Steuerschluessel {
  code: SteuerschluesselCode;
  bezeichnung: string;
  satzProzent: number;
  /** Konto, auf das der Steueranteil gebucht wird; bei selbstberechnenden Schlüsseln das Vorsteuerkonto; null = kein Steueranteil. */
  steuerkonto: string | null;
  /**
   * Nur bei selbstberechnenden Schlüsseln (Reverse Charge, innergemeinschaftlicher Erwerb): Konto der geschuldeten Umsatzsteuer.
   * Der Betrag enthält dann keine Steuer; Vorsteuer und Umsatzsteuer werden zusätzlich in gleicher Höhe gebucht.
   */
  umsatzsteuerkonto?: string;
  /** Nur für Rechnungsbuchungen bei Ist-Versteuerung; in Auswahllisten ausgeblendet. */
  nurRechnung?: true;
}

export const STEUERSCHLUESSEL: Steuerschluessel[] = [
  { code: 'VST19', bezeichnung: 'Vorsteuer 19 %', satzProzent: 19, steuerkonto: '1576' },
  { code: 'VST7', bezeichnung: 'Vorsteuer 7 %', satzProzent: 7, steuerkonto: '1571' },
  { code: 'UST19', bezeichnung: 'Umsatzsteuer 19 %', satzProzent: 19, steuerkonto: '1776' },
  { code: 'UST7', bezeichnung: 'Umsatzsteuer 7 %', satzProzent: 7, steuerkonto: '1771' },
  { code: 'UST19_NF', bezeichnung: 'Umsatzsteuer 19 % nicht fällig (Ist-Versteuerung)', satzProzent: 19, steuerkonto: '1766', nurRechnung: true },
  { code: 'UST7_NF', bezeichnung: 'Umsatzsteuer 7 % nicht fällig (Ist-Versteuerung)', satzProzent: 7, steuerkonto: '1761', nurRechnung: true },
  { code: 'FREI', bezeichnung: 'Steuerfrei', satzProzent: 0, steuerkonto: null },
  { code: 'KEIN', bezeichnung: 'Ohne Steuer / nicht steuerbar', satzProzent: 0, steuerkonto: null },
  { code: 'RC19_EU', bezeichnung: 'Reverse Charge 19 % (Leistung aus EU-Land, § 13b Abs. 1)', satzProzent: 19, steuerkonto: '1577', umsatzsteuerkonto: '1787' },
  { code: 'RC19_DRITT', bezeichnung: 'Reverse Charge 19 % (Leistung aus Drittland, § 13b Abs. 2 Nr. 1)', satzProzent: 19, steuerkonto: '1577', umsatzsteuerkonto: '1787' },
  { code: 'IGE19', bezeichnung: 'Innergemeinschaftlicher Erwerb 19 %', satzProzent: 19, steuerkonto: '1574', umsatzsteuerkonto: '1774' },
];

export function istSelbstberechnend(s: Steuerschluessel): boolean {
  return s.umsatzsteuerkonto !== undefined;
}

export const STEUERSCHLUESSEL_CODES = STEUERSCHLUESSEL.map((s) => s.code) as [SteuerschluesselCode, ...SteuerschluesselCode[]];

export function steuerschluesselNachCode(code: SteuerschluesselCode): Steuerschluessel {
  const s = STEUERSCHLUESSEL.find((x) => x.code === code);
  if (!s) throw new Error(`Unbekannter Steuerschlüssel: ${code}`);
  return s;
}
