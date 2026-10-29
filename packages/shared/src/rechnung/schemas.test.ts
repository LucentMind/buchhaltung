import { describe, expect, it } from 'vitest';
import { ArtikelEingabeSchema, KundeEingabeSchema, RechnungEinstellungSchema, RechnungEntwurfSchema } from './schemas';

describe('Schemas Rechnungen', () => {
  it('Privatkunde bekommt immer PDF', () => {
    expect(KundeEingabeSchema.parse({ typ: 'privat', name: 'Erika Muster', format: 'zugferd' }).format).toBe('pdf');
  });
  it('XRechnung braucht Käuferreferenz', () => {
    expect(KundeEingabeSchema.safeParse({ typ: 'unternehmen', name: 'Amt', format: 'xrechnung' }).success).toBe(false);
    expect(KundeEingabeSchema.safeParse({ typ: 'unternehmen', name: 'Amt', format: 'xrechnung', kaeuferreferenz: '991-12345-67' }).success).toBe(true);
  });
  it('Artikel mit 0 % braucht Befreiungsgrund', () => {
    expect(ArtikelEingabeSchema.safeParse({ name: 'Buch', einheit: 'H87', preisCent: 1000, preisBrutto: true, steuersatz: 0, erloeskonto: '8100' }).success).toBe(false);
  });
  it('Leistung bis nicht vor Leistung von', () => {
    const e = { kundeId: 1, rechnungsdatum: '2026-11-02', leistungVon: '2026-10-31', leistungBis: '2026-10-01', preisart: 'netto', positionen: [] };
    expect(RechnungEntwurfSchema.safeParse(e).success).toBe(false);
  });
  it('Einstellungen: IBAN normalisiert und geprüft, Nummernformat geprüft', () => {
    const basis = { iban: 'de89 3704 0044 0532 0130 00', formatRechnung: 'R-{N:5}', formatKunde: 'K-{N:5}' };
    expect(RechnungEinstellungSchema.parse(basis).iban).toBe('DE89370400440532013000');
    expect(RechnungEinstellungSchema.safeParse({ ...basis, iban: 'DE88370400440532013000' }).success).toBe(false);
    expect(RechnungEinstellungSchema.safeParse({ ...basis, formatRechnung: 'R-1' }).success).toBe(false);
  });
});
