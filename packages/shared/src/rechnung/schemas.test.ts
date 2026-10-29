import { describe, expect, it } from 'vitest';
import { ArtikelEingabeSchema, KundeEingabeSchema, RechnungEinstellungSchema, RechnungEntwurfSchema } from './schemas';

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
  it('Artikel mit 0 % braucht Befreiungsgrund', () => {
    const r = ArtikelEingabeSchema.safeParse({ name: 'Buch', einheit: 'H87', preisCent: 1000, preisBrutto: true, steuersatz: 0, erloeskonto: '8100' });
    expect(r.success).toBe(false);
    expect(pfade(r)).toContainEqual(['befreiungsgrund']);
  });
  it('Leistung bis nicht vor Leistung von', () => {
    const e = { kundeId: 1, rechnungsdatum: '2026-11-02', leistungVon: '2026-10-31', leistungBis: '2026-10-01', preisart: 'netto', positionen: [] };
    const r = RechnungEntwurfSchema.safeParse(e);
    expect(r.success).toBe(false);
    expect(pfade(r)).toContainEqual(['leistungBis']);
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
