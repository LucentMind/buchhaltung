import { describe, expect, it } from 'vitest';
import { pruefePflichtangaben, type PflichtangabenEingabe } from './pflichtangaben';

const basis = (): PflichtangabenEingabe => ({
  stammdaten: { firma: 'Muster GmbH', strasse: 'Musterstraße', hausnummer: '13', plz: '80331', ort: 'München', steuernummer: '', ustId: 'DE999999999', registergericht: 'Amtsgericht München', handelsregisternummer: 'HRB 123456', geschaeftsfuehrer: 'Max Muster' },
  einstellung: { iban: 'DE89370400440532013000', kontaktName: 'Max Muster', telefon: '089 123456', email: 'rechnung@muster-gmbh.de' },
  kunde: { typ: 'unternehmen', name: 'Kundenfirma GmbH', strasse: 'Kundenweg', plz: '10115', ort: 'Berlin', email: 'buchhaltung@kundenfirma.de' },
  format: 'zugferd',
  kaeuferreferenz: null,
  leistungVon: '2026-10-01',
  positionen: [{ artikelId: null, text: 'Android Development Oktober', mengeMilli: 1000, einheit: 'C62', preisCent: 130_000, steuersatz: 19, befreiungsgrund: '', erloeskonto: '8400' }],
  bruttoCent: 154_700,
});

describe('Pflichtangaben', () => {
  it('vollständig: keine Befunde', () => {
    expect(pruefePflichtangaben(basis())).toEqual([]);
  });

  it('§35a GmbHG und Steuernummer', () => {
    const e = basis();
    e.stammdaten = { ...e.stammdaten, registergericht: '', handelsregisternummer: '', geschaeftsfuehrer: '', ustId: '' };
    expect(pruefePflichtangaben(e).map((b) => b.feld)).toEqual(['steuernummer', 'registergericht', 'handelsregisternummer', 'geschaeftsfuehrer']);
  });

  it('Kundenanschrift nur über 250 € Pflicht', () => {
    const e = basis();
    e.kunde = { ...e.kunde, strasse: '', plz: '', ort: '' };
    expect(pruefePflichtangaben(e).map((b) => b.feld)).toEqual(['kundeAnschrift']);
    expect(pruefePflichtangaben({ ...e, bruttoCent: 25_000 })).toEqual([]);
  });

  it('XRechnung: Käuferreferenz, Kontakt, E-Mail des Kunden', () => {
    const e = { ...basis(), format: 'xrechnung' as const };
    e.einstellung = { ...e.einstellung, telefon: '' };
    e.kunde = { ...e.kunde, email: '' };
    expect(pruefePflichtangaben(e).map((b) => b.feld)).toEqual(['kaeuferreferenz', 'telefon', 'kundeEmail']);
  });

  it('XRechnung: PLZ und Ort des Kunden sind unabhängig vom Betrag Pflicht', () => {
    const e = { ...basis(), format: 'xrechnung' as const, kaeuferreferenz: '04011000-12345-67', bruttoCent: 10_000 };
    e.kunde = { ...e.kunde, plz: '', ort: '' };
    expect(pruefePflichtangaben(e).map((b) => b.feld)).toEqual(['kundeAnschrift']);
    // Über 250 €: derselbe Befund nur einmal.
    expect(pruefePflichtangaben({ ...e, bruttoCent: 154_700 }).map((b) => b.feld)).toEqual(['kundeAnschrift']);
  });

  it('Positionen, Leistungsdatum, IBAN, Befreiungsgrund', () => {
    const e = basis();
    e.leistungVon = null;
    e.einstellung = { ...e.einstellung, iban: '' };
    e.positionen = [{ ...e.positionen[0]!, steuersatz: 0, befreiungsgrund: '' }];
    expect(pruefePflichtangaben(e).map((b) => b.feld)).toEqual(['iban', 'leistungVon', 'steuerfrei', 'befreiungsgrund']);
    expect(pruefePflichtangaben({ ...basis(), positionen: [] }).map((b) => b.feld)).toEqual(['positionen']);
  });

  it('verschiedene Befreiungsgründe auf einer Rechnung', () => {
    const e = basis();
    const p = { ...e.positionen[0]!, steuersatz: 0 as const };
    e.positionen = [{ ...p, befreiungsgrund: 'A' }, { ...p, befreiungsgrund: 'B' }];
    expect(pruefePflichtangaben(e).map((b) => b.feld)).toEqual(['steuerfrei', 'befreiungsgrund']);
  });

  it('steuerfreie Positionen (0 %) sind noch gesperrt, auch mit Befreiungsgrund', () => {
    const e = basis();
    e.positionen = [e.positionen[0]!, { ...e.positionen[0]!, steuersatz: 0, befreiungsgrund: 'Steuerfrei nach § 4 Nr. 8 UStG' }];
    expect(pruefePflichtangaben(e)).toEqual([{ feld: 'steuerfrei', text: 'Steuerfreie Positionen (0 %) werden noch nicht unterstützt', ziel: 'rechnung' }]);
  });

  it('Gesamtbetrag muss positiv sein', () => {
    expect(pruefePflichtangaben({ ...basis(), bruttoCent: 0 }).map((b) => b.feld)).toEqual(['summe']);
  });
});
