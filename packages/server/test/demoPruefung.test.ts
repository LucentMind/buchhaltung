import { describe, expect, it } from 'vitest';
import { darfErsetzen } from '../scripts/demoPruefung';

describe('darfErsetzen', () => {
  it('erlaubt den Demo-Datensatz der Muster GmbH', () => {
    expect(darfErsetzen('Muster GmbH', 40)).toBe(true);
  });

  it('erlaubt eine leere Firma nur ohne Buchungen', () => {
    expect(darfErsetzen('', 0)).toBe(true);
    expect(darfErsetzen('', 1)).toBe(false);
  });

  it('verweigert ohne Stammdaten-Zeile', () => {
    expect(darfErsetzen(null, 0)).toBe(false);
  });

  it('verweigert eine andere Firma', () => {
    expect(darfErsetzen('Andere GmbH', 0)).toBe(false);
  });
});
