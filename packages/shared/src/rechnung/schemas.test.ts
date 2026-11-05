import { describe, expect, it } from 'vitest';
import { AltpostenEingabeSchema, ArtikelEingabeSchema, KundeEingabeSchema, RechnungEinstellungSchema, RechnungEntwurfSchema } from './schemas';

const pfade = (r: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) => (r.error?.issues ?? []).map((i) => i.path);

describe('Schemas Rechnungen', () => {
  it('Privatkunde bekommt immer PDF', () => {
    expect(KundeEingabeSchema.parse({ typ: 'privat', name: 'Erika Muster', format: 'zugferd' }).format).toBe('pdf');
  });
  it('XRechnung braucht Käuferreferenz', () => {
    const ohne = KundeEingabeSchema.safeParse({ typ: 'unternehmen', name: 'Amt', format: 'xrechnung' });
    expect(ohne.success).toBe(false);
    expect(pfade(ohne)).toContainEqual(['kaeuferreferenz']);
    expect(KundeEingabeSchema.safeParse({ typ: 'unternehmen', name: 'Amt', format: 'xrechnung', kaeuferreferenz: '991-12345-67' }).success).toBe(true);
  });
  it('Artikel mit 0 % wird noch nicht unterstützt, auch mit Befreiungsgrund', () => {
    const r = ArtikelEingabeSchema.safeParse({ name: 'Buch', einheit: 'H87', preisCent: 1000, preisBrutto: true, steuersatz: 0, befreiungsgrund: 'Steuerfrei nach § 4 Nr. 8 UStG', erloeskonto: '8100' });
    expect(r.success).toBe(false);
    expect(r.error?.issues).toEqual([expect.objectContaining({ path: ['steuersatz'], message: 'Steuerfreie Positionen (0 %) werden noch nicht unterstützt' })]);
    expect(ArtikelEingabeSchema.safeParse({ name: 'Buch', preisCent: 1000, steuersatz: 7, erloeskonto: '8300' }).success).toBe(true);
  });
  it('Altposten mit 0 % wird abgelehnt', () => {
    const a = { kundeId: 1, nummer: 'A-1', rechnungsdatum: '2025-12-01', leistungVon: '2025-11-01', faelligAm: '2025-12-15', buchen: true };
    const r = AltpostenEingabeSchema.safeParse({ ...a, saetze: [{ satz: 0, nettoCent: 1000, steuerCent: 0, erloeskonto: '8100', befreiungsgrund: 'x' }] });
    expect(r.success).toBe(false);
    expect(r.error?.issues).toEqual([expect.objectContaining({ path: ['saetze', 0, 'satz'], message: 'Steuerfreie Positionen (0 %) werden noch nicht unterstützt' })]);
    expect(AltpostenEingabeSchema.safeParse({ ...a, saetze: [{ satz: 19, nettoCent: 1000, steuerCent: 190, erloeskonto: '8400' }] }).success).toBe(true);
  });
  it('Altposten: jeder Satz nur einmal, Leistung bis nicht vor Leistung von', () => {
    const a = { kundeId: 1, nummer: 'A-1', rechnungsdatum: '2025-12-01', leistungVon: '2025-11-01', faelligAm: '2025-12-15', buchen: true };
    const s19 = { satz: 19, nettoCent: 1000, steuerCent: 190, erloeskonto: '8400' };
    const doppelt = AltpostenEingabeSchema.safeParse({ ...a, saetze: [s19, s19] });
    expect(doppelt.error?.issues).toEqual([expect.objectContaining({ path: ['saetze'], message: 'Jeder Steuersatz darf nur einmal vorkommen' })]);
    const zeitraum = AltpostenEingabeSchema.safeParse({ ...a, leistungBis: '2025-10-31', saetze: [s19] });
    expect(zeitraum.error?.issues).toEqual([expect.objectContaining({ path: ['leistungBis'], message: 'Leistungszeitraum endet vor dem Beginn' })]);
    expect(AltpostenEingabeSchema.safeParse({ ...a, leistungBis: '2025-11-01', saetze: [s19, { ...s19, satz: 7, steuerCent: 70, erloeskonto: '8300' }] }).success).toBe(true);
  });
  it('Leistung bis nicht vor Leistung von', () => {
    const e = { kundeId: 1, rechnungsdatum: '2026-11-02', leistungVon: '2026-10-31', leistungBis: '2026-10-01', preisart: 'netto', positionen: [] };
    const r = RechnungEntwurfSchema.safeParse(e);
    expect(r.success).toBe(false);
    expect(pfade(r)).toContainEqual(['leistungBis']);
  });
  it('Einstellungen: sagt, was an IBAN und BIC nicht stimmt', () => {
    const basis = { formatRechnung: 'R-{N:5}', formatKunde: 'K-{N:5}' };
    const meldung = (e: { iban?: string; bic?: string }) => RechnungEinstellungSchema.safeParse({ ...basis, ...e }).error?.issues[0]?.message;
    expect(meldung({ iban: 'hallo' })).toBe('IBAN beginnt mit Ländercode und zwei Prüfziffern, z. B. DE89 3704 …');
    expect(meldung({ iban: 'DE89 3704 0044 0532 0130' })).toBe('Deutsche IBAN hat 22 Stellen, hier sind es 20');
    expect(meldung({ iban: 'DE88 3704 0044 0532 0130 00' })).toBe('Prüfziffer der IBAN stimmt nicht, bitte auf Tippfehler prüfen');
    expect(meldung({ bic: 'COBA' })).toBe('BIC hat 8 oder 11 Stellen, z. B. COBADEFFXXX');
    expect(RechnungEinstellungSchema.safeParse({ ...basis, iban: '' }).success).toBe(true);
  });

  it('Einstellungen: IBAN normalisiert und geprüft, Nummernformat geprüft', () => {
    const basis = { iban: 'de89 3704 0044 0532 0130 00', formatRechnung: 'R-{N:5}', formatKunde: 'K-{N:5}' };
    expect(RechnungEinstellungSchema.parse(basis).iban).toBe('DE89370400440532013000');
    const ibanFalsch = RechnungEinstellungSchema.safeParse({ ...basis, iban: 'DE89370400440532013000'.replace(/^DE89/, 'DE88') });
    expect(ibanFalsch.success).toBe(false);
    expect(pfade(ibanFalsch)).toContainEqual(['iban']);
    const formatFalsch = RechnungEinstellungSchema.safeParse({ ...basis, formatRechnung: 'R-1' });
    expect(formatFalsch.success).toBe(false);
    expect(pfade(formatFalsch)).toContainEqual(['formatRechnung']);
  });
});
