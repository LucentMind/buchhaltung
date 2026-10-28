import { describe, expect, it } from 'vitest';
import { STANDARD_TITEL, anzeigeFirma } from './firma';

describe('anzeigeFirma', () => {
  it('nimmt die Firma und sonst den Standardtitel', () => {
    expect(anzeigeFirma(' Muster GmbH ')).toBe('Muster GmbH');
    expect(anzeigeFirma('')).toBe(STANDARD_TITEL);
    expect(anzeigeFirma(undefined)).toBe('Buchhaltung');
  });
});
