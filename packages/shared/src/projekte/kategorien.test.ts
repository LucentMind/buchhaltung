import { describe, expect, it } from 'vitest';
import { kontoTypVorschlag } from '../konten';
import { SKR03_VOLLSTAENDIG } from '../skr03';
import { KATEGORIEN, kategorieName, kategorieVon, standardKategorie } from './kategorien';

describe('standardKategorie', () => {
  it.each([
    ['8400', 'ertrag', 'umsatz'], ['8736', 'ertrag', 'umsatz'], ['2650', 'ertrag', 'sonst_ertrag'], ['7000', 'ertrag', 'sonst_ertrag'],
    ['3100', 'aufwand', 'fremdleistung'], ['3400', 'aufwand', 'ware'], ['4120', 'aufwand', 'personal'], ['4210', 'aufwand', 'raum'],
    ['4280', 'aufwand', 'raum'], ['4240', 'aufwand', 'energie'], ['4230', 'aufwand', 'energie'], ['4380', 'aufwand', 'beitraege'],
    ['4500', 'aufwand', 'fahrzeug'], ['4600', 'aufwand', 'werbung'], ['4650', 'aufwand', 'reise'], ['4806', 'aufwand', 'software'],
    ['4964', 'aufwand', 'software'], ['4830', 'aufwand', 'afa'], ['4855', 'aufwand', 'afa'], ['4810', 'aufwand', 'sonstiges'],
    ['4910', 'aufwand', 'buero'], ['4930', 'aufwand', 'buero'], ['4925', 'aufwand', 'kommunikation'], ['4945', 'aufwand', 'fortbildung'],
    ['4955', 'aufwand', 'beratung'], ['4957', 'aufwand', 'beratung'], ['4970', 'aufwand', 'bank'], ['4340', 'aufwand', 'steuern'],
    ['4900', 'aufwand', 'sonstiges'], ['2400', 'aufwand', 'sonstiges'],
  ] as const)('%s (%s) → %s', (konto, typ, erwartet) => {
    expect(standardKategorie(konto, typ)).toBe(erwartet);
  });

  it('Ertragsteuern und Bilanzkonten haben keine Kategorie', () => {
    expect(standardKategorie('4320', 'aufwand')).toBeNull();
    expect(standardKategorie('2200', 'aufwand')).toBeNull();
    expect(standardKategorie('1200', 'aktiv')).toBeNull();
    expect(standardKategorie('1776', 'steuer')).toBeNull();
  });

  it('jedes GuV-Konto des SKR03 bekommt genau eine bekannte Kategorie (außer Ertragsteuern)', () => {
    const bekannt = new Set(KATEGORIEN.map((k) => k.schluessel));
    for (const k of SKR03_VOLLSTAENDIG) {
      const typ = kontoTypVorschlag(k.nummer);
      if (typ !== 'aufwand' && typ !== 'ertrag') continue;
      const n = Number(k.nummer);
      const ertragsteuer = typ === 'aufwand' && ((n >= 2200 && n <= 2289) || n === 4320);
      const kat = standardKategorie(k.nummer, typ);
      if (ertragsteuer) expect(kat, k.nummer).toBeNull();
      else expect(bekannt.has(kat!), k.nummer).toBe(true);
    }
  });
});

describe('kategorieVon', () => {
  it('Überschreibung gewinnt, aber nie für Konten ohne Standard', () => {
    expect(kategorieVon('4900', 'aufwand', 'software')).toBe('software');
    expect(kategorieVon('4900', 'aufwand', null)).toBe('sonstiges');
    expect(kategorieVon('4320', 'aufwand', 'software')).toBeNull();
  });
  it('Namen sind deutsch', () => {
    expect(kategorieName('beitraege')).toBe('Versicherungen, Beiträge & Abgaben');
  });
});
