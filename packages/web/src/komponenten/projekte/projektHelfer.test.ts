import type { Buchung, Konto } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { guvKontoMenge, hatGuvZeile, prozentText } from './projektHelfer';

const konto = (nummer: string, typ: Konto['typ']): Konto => ({ id: Number(nummer), nummer, name: nummer, typ, taxonomiePosition: null, aktiv: true });

describe('projektHelfer', () => {
  it('erkennt Buchungen mit Erfolgskonto', () => {
    const guv = guvKontoMenge([konto('1200', 'aktiv'), konto('4970', 'aufwand'), konto('8400', 'ertrag')]);
    const b = (konten: string[]) => ({ zeilen: konten.map((k) => ({ konto: k })) }) as unknown as Buchung;
    expect(hatGuvZeile(b(['1200', '4970']), guv)).toBe(true);
    expect(hatGuvZeile(b(['1200', '1360']), guv)).toBe(false);
  });
  it('formatiert Anteile', () => {
    expect(prozentText(0.25)).toBe('25,0 %');
    expect(prozentText(null)).toBe('–');
  });
});
