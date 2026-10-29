import { describe, expect, it } from 'vitest';
import { BelegFelderSchema, BelegeingangEinstellungenSchema, STANDARD_BELEGEINGANG } from './belegeingang';

describe('Belegeingang-Schemas', () => {
  it('Felder: null leert, fehlende Felder bleiben unverändert, Betrag muss positiv sein', () => {
    expect(BelegFelderSchema.parse({ datum: null, aussteller: ' Muster GmbH ' })).toEqual({ datum: null, aussteller: 'Muster GmbH' });
    expect(() => BelegFelderSchema.parse({ betragCent: 0 })).toThrow();
    expect(() => BelegFelderSchema.parse({ datum: '2025-02-30' })).toThrow();
  });

  it('Einstellungen: Standard ist gültig, Deckel zwischen 0 und 1000, Modell aus der Liste', () => {
    expect(BelegeingangEinstellungenSchema.parse(STANDARD_BELEGEINGANG)).toEqual({ modus: 'manuell', deckelUsd: 2, modell: 'claude-sonnet-5-5' });
    expect(() => BelegeingangEinstellungenSchema.parse({ ...STANDARD_BELEGEINGANG, deckelUsd: -1 })).toThrow();
    expect(() => BelegeingangEinstellungenSchema.parse({ ...STANDARD_BELEGEINGANG, modell: 'gpt' })).toThrow();
  });
});
