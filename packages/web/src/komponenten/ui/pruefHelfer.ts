import { feldFehler, IsoDatumSchema, parseBetrag } from '@buchhaltung/shared';

/** Prüft einen getippten Betrag; `min`: größer als null (Standard), ab null oder ohne Untergrenze. */
export function betragFehler(text: string, { pflicht = true, min = 'positiv' }: { pflicht?: boolean; min?: 'positiv' | 'null' | 'keine' } = {}): string | undefined {
  if (text.trim() === '') return pflicht ? 'Betrag fehlt' : undefined;
  let cent: number;
  try {
    cent = parseBetrag(text);
  } catch {
    return 'Betrag ungültig, z. B. 1.234,56';
  }
  if (min === 'positiv' && cent <= 0) return 'Betrag muss größer als null sein';
  if (min === 'null' && cent < 0) return 'Betrag darf nicht negativ sein';
  return undefined;
}

export function datumFehler(text: string, { pflicht = true }: { pflicht?: boolean } = {}): string | undefined {
  if (text === '' && !pflicht) return undefined;
  return feldFehler(IsoDatumSchema, text)[''];
}

export const laengeFehler = (text: string, max: number): string | undefined => (text.trim().length > max ? `Höchstens ${max} Zeichen` : undefined);
