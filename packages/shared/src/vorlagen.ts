import type { SteuerschluesselCode } from './steuerschluessel';

export interface VorlageVorbelegung {
  name: string;
  textMuster: string;
  gegenkonto: string;
  finanzkonto: string;
  richtung: 'ausgabe' | 'einnahme';
  steuerschluessel: SteuerschluesselCode;
  /** Regex ohne Groß-/Kleinschreibung auf „Empfänger Verwendungszweck“ beim Bank-Import. */
  importRegex: string | null;
  /** Ausbaustufe, mit der die Vorlage dazukam; der Seed spielt jede Stufe genau einmal ein. */
  stufe: number;
}

/** Vorlagen, die beim Start angelegt werden (Spec 5.2); spätere Stufen erreichen auch bestehende Datenbanken. */
export const VORLAGEN_VORBELEGT: VorlageVorbelegung[] = [
  { name: 'Bankgebühren', textMuster: 'Bankgebühren', gegenkonto: '4970', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: 'bankgeb|kontof', stufe: 1 },
  { name: 'IHK-Beitrag', textMuster: 'IHK-Beitrag', gegenkonto: '4380', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: '\\bihk\\b', stufe: 1 },
  { name: 'Bundesanzeiger / eBilanz-Online', textMuster: 'Bundesanzeiger eBilanz-Online', gegenkonto: '4957', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'VST19', importRegex: 'bundesanzeiger|ebilanz', stufe: 1 },
  { name: 'Umsatzsteuer-Erstattung', textMuster: 'Umsatzsteuer-Erstattung Finanzamt', gegenkonto: '1790', finanzkonto: '1200', richtung: 'einnahme', steuerschluessel: 'KEIN', importRegex: 'finanzamt.*(erstatt|ust|umsatzsteuer)', stufe: 1 },
  // Erstattung verauslagter Beträge; die Auslage selbst steht vorher als Aufwand an 1700 (bzw. 0730 bei Gesellschaftern).
  { name: 'Auslagenerstattung (Bank)', textMuster: 'Auslagenerstattung', gegenkonto: '1700', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: 'auslage', stufe: 2 },
  { name: 'Auslagenerstattung (Kasse)', textMuster: 'Auslagenerstattung', gegenkonto: '1700', finanzkonto: '1000', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: null, stufe: 2 },
];
