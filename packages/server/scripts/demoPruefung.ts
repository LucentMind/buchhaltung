import { MUSTER_STAMMDATEN } from '../src/demo/stammdaten';

/**
 * Wahr, wenn ein vorhandener Datenordner mit --ersetzen überschrieben werden darf: nur der Demo-Datensatz
 * oder eine noch unbenutzte Buchhaltung (leere Firma und keine Buchungen).
 */
export function darfErsetzen(firma: string | null, buchungen: number): boolean {
  if (firma === null) return false;
  return firma === MUSTER_STAMMDATEN.firma || (firma === '' && buchungen === 0);
}
