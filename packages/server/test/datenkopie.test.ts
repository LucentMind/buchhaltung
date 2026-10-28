import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { istGleicherOrdner } from '../scripts/datenkopiePruefung';

describe('istGleicherOrdner', () => {
  it('erkennt denselben Ordner trotz Schreibweise von Pfad und Trennzeichen', () => {
    const a = resolve('daten', 'quelle');
    expect(istGleicherOrdner(a, a)).toBe(true);
    expect(istGleicherOrdner(a, resolve('daten', 'zwischen', '..', 'quelle'))).toBe(true);
  });

  it('unterscheidet Groß-/Kleinschreibung nur unter Windows', () => {
    const a = resolve('daten', 'Quelle');
    const b = resolve('daten', 'quelle');
    expect(istGleicherOrdner(a, b, 'win32')).toBe(true);
    expect(istGleicherOrdner(a, b, 'linux')).toBe(false);
  });

  it('lässt verschiedene Ordner zu', () => {
    expect(istGleicherOrdner(resolve('daten'), resolve('daten-kopie'))).toBe(false);
  });
});
