import type { Buchung } from '@buchhaltung/shared';
import { createContext, useContext } from 'react';
import type { BuchungVorbelegung } from '../komponenten/buchungHelfer';

export interface ErfassungStart {
  vorbelegung?: BuchungVorbelegung;
  titel?: string;
  /** Nach dem Buchen aufgerufen (etwa Beleg zuordnen); danach schließt die Schublade. */
  nachBuchen?: (b: Buchung) => Promise<void>;
}

export type OeffneErfassung = (start?: ErfassungStart) => void;

/** Öffnet die Buchungs-Schublade der App von jeder Seite aus. */
export const ErfassungKontext = createContext<OeffneErfassung | null>(null);

export function useErfassung(): OeffneErfassung {
  const f = useContext(ErfassungKontext);
  if (!f) throw new Error('useErfassung außerhalb von ErfassungKontext');
  return f;
}
