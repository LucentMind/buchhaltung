import { describe, expect, it } from 'vitest';
import { KontoEingabeSchema } from './schemas';
import { SKR03_VOLLSTAENDIG } from './skr03';

describe('SKR03 vollständig', () => {
  it('ist umfangreich, eindeutig, vierstellig und sortiert', () => {
    expect(SKR03_VOLLSTAENDIG.length).toBeGreaterThanOrEqual(1200);
    const nummern = SKR03_VOLLSTAENDIG.map((k) => k.nummer);
    expect(new Set(nummern).size).toBe(nummern.length);
    for (const n of nummern) expect(n).toMatch(/^\d{4}$/);
    expect([...nummern].sort()).toEqual(nummern);
    for (const k of SKR03_VOLLSTAENDIG) expect(k.name.trim().length).toBeGreaterThan(2);
  });

  it('hat gültige Namen ohne Fußnoten und Silbentrennreste', () => {
    for (const k of SKR03_VOLLSTAENDIG) {
      expect(KontoEingabeSchema.safeParse({ nummer: k.nummer, name: k.name, typ: 'aktiv' }).success, k.nummer).toBe(true);
      expect(k.name, k.nummer).toBe(k.name.trim());
      expect(k.name, k.nummer).not.toMatch(/[A-Za-zäöüß)]\d{1,2}\)$|-$|^- /);
      expect(k.name.split('(').length, k.nummer).toBe(k.name.split(')').length);
    }
  });

  it('enthält die Standardkonten mit DATEV-Bezeichnungen', () => {
    const name = (n: string) => SKR03_VOLLSTAENDIG.find((k) => k.nummer === n)?.name;
    expect(name('0800')).toBe('Gezeichnetes Kapital');
    expect(name('1000')).toBe('Kasse');
    expect(name('1200')).toBe('Bank');
    expect(name('1360')).toBe('Geldtransit');
    expect(name('1571')).toBe('Abziehbare Vorsteuer 7 %');
    expect(name('1575')).toBeUndefined();
    expect(name('1576')).toBe('Abziehbare Vorsteuer 19 %');
    expect(name('1551')).toBe('Darlehen – Restlaufzeit bis 1 Jahr');
    expect(name('0490')).toBe('Sonstige Betriebs- und Geschäftsausstattung');
    expect(name('1776')).toMatch(/^Umsatzsteuer 19 %/);
    expect(name('4970')).toBe('Nebenkosten des Geldverkehrs');
    expect(name('8400')).toMatch(/^Erlöse 19 % USt/);
    for (const n of ['0027', '0490', '0860', '0868', '0955', '1400', '1600', '1780', '1790', '2200', '2208', '4320', '4360', '4380', '4830', '4950', '4957', '8125', '8300', '4930', '4806']) {
      expect(name(n), n).toBeDefined();
    }
  });
});
