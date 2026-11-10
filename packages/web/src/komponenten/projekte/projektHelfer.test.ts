import type { Buchung, Konto } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { guvKontoMenge, hatGuvZeile, prozentText, sammelBestaetigung, vorlagenProjekt } from './projektHelfer';

const konto = (nummer: string, typ: Konto['typ']): Konto => ({ id: Number(nummer), nummer, name: nummer, typ, taxonomiePosition: null, aktiv: true });

describe('sammelBestaetigung', () => {
  const projekte = [{ id: 3, name: 'Alpha' }];
  it('fragt ohne Projektfilter', () => {
    expect(sammelBestaetigung([{ projektId: null }, { projektId: null }], null, 3, projekte)).toBe('2 Buchungen dem Projekt „Alpha“ zuordnen? Bestehende Zuordnungen werden überschrieben.');
  });
  it('fragt bei Buchungen eines anderen Projekts, auch mit Filter', () => {
    expect(sammelBestaetigung([{ projektId: 4 }], 'allgemein', null, projekte)).toContain('dem Projekt Allgemein');
    expect(sammelBestaetigung([{ projektId: 4 }], 4, 3, projekte)).not.toBeNull();
  });
  it('fragt nicht, wenn gefiltert wird und nichts überschrieben wird', () => {
    expect(sammelBestaetigung([{ projektId: null }, { projektId: 3 }], 'allgemein', 3, projekte)).toBeNull();
  });
});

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

describe('vorlagenProjekt', () => {
  const projekte = [{ id: 1, status: 'aktiv' }, { id: 2, status: 'beendet' }];
  it('nur aktive Projekte der Vorlage', () => {
    expect(vorlagenProjekt({ projektId: 1 }, projekte)).toBe(1);
    expect(vorlagenProjekt({ projektId: 2 }, projekte)).toBeNull();
    expect(vorlagenProjekt({ projektId: null }, projekte)).toBeNull();
    expect(vorlagenProjekt(undefined, projekte)).toBeNull();
  });
});
