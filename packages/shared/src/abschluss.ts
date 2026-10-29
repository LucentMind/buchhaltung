import { AbschlussSchrittSchema, type AbschlussSchritt } from './schemas';

/** Schritte des Abschlussablaufs in Ablaufreihenfolge (aus dem Zod-Schema, damit es nur eine Quelle gibt). */
export const ABSCHLUSS_SCHRITTE = AbschlussSchrittSchema.options;

export const SCHRITT_NAMEN: Record<AbschlussSchritt, string> = {
  afa: 'AfA-Buchungen',
  ust: 'Umsatzsteuer-Verrechnung',
  rueckstellung: 'Steuerrückstellungen',
  ergebnis: 'Ergebnisbuchung',
  verwendung: 'Ergebnisverwendung',
};

export function istAbschlussSchritt(s: string | null | undefined): s is AbschlussSchritt {
  return s !== null && s !== undefined && (ABSCHLUSS_SCHRITTE as readonly string[]).includes(s);
}
