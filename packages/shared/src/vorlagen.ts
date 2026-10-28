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
}

/** Vorlagen, die beim ersten Start angelegt werden (Spec 5.2). */
export const VORLAGEN_VORBELEGT: VorlageVorbelegung[] = [
  { name: 'Bankgebühren', textMuster: 'Bankgebühren', gegenkonto: '4970', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: 'bankgeb|kontof' },
  { name: 'IHK-Beitrag', textMuster: 'IHK-Beitrag', gegenkonto: '4380', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: '\\bihk\\b' },
  { name: 'Bundesanzeiger / eBilanz-Online', textMuster: 'Bundesanzeiger eBilanz-Online', gegenkonto: '4957', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'VST19', importRegex: 'bundesanzeiger|ebilanz' },
  { name: 'Umsatzsteuer-Erstattung', textMuster: 'Umsatzsteuer-Erstattung Finanzamt', gegenkonto: '1790', finanzkonto: '1200', richtung: 'einnahme', steuerschluessel: 'KEIN', importRegex: 'finanzamt.*(erstatt|ust|umsatzsteuer)' },
];
