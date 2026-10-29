import { describe, expect, it } from 'vitest';
import { ABSCHLUSS_SCHRITTE, SCHRITT_NAMEN, istAbschlussSchritt } from './abschluss';
import { UST_KONTEN, UST_VERRECHNUNG_KONTEN, UST_VERRECHNUNG_ZIEL } from './konten';

describe('Abschluss-Konstanten', () => {
  it('kennt die Schritte in Ablaufreihenfolge mit Namen', () => {
    expect(ABSCHLUSS_SCHRITTE).toEqual(['afa', 'ust', 'rueckstellung', 'ergebnis', 'verwendung']);
    expect(Object.keys(SCHRITT_NAMEN)).toEqual([...ABSCHLUSS_SCHRITTE]);
    expect(istAbschlussSchritt('ergebnis')).toBe(true);
    expect(istAbschlussSchritt('anpassung')).toBe(false);
    expect(istAbschlussSchritt(null)).toBe(false);
  });

  it('UST_KONTEN umfasst die Verrechnungskonten, 1789 und das Ziel', () => {
    expect(UST_KONTEN).toEqual(['1571', '1574', '1575', '1576', '1577', '1770', '1771', '1774', '1776', '1780', '1781', '1787', '1789', '1790']);
    for (const k of UST_VERRECHNUNG_KONTEN) expect(UST_KONTEN).toContain(k);
    expect(UST_KONTEN).toContain(UST_VERRECHNUNG_ZIEL);
  });
});
