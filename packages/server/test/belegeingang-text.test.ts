import { describe, expect, it } from 'vitest';
import { liesTextebene, werteAusText } from '../src/dienste/belegeingangText';
import { pdfMitZeilen } from './belegPdf';

describe('werteAusText', () => {
  it('liest eine deutsche Rechnung: Nettosumme zählt nicht', () => {
    const r = werteAusText('Muster Software GmbH\nMusterweg 1\nRechnungsnummer: R-2025-0042\nRechnungsdatum: 03.03.2025\nSumme netto 100,00 EUR\nUSt 19 % 19,00 EUR\nGesamtbetrag 119,00 EUR\n');
    expect(r).toEqual({ werte: { datum: '2025-03-03', betragCent: 11_900, aussteller: 'Muster Software GmbH', rechnungsnummer: 'R-2025-0042' }, erkannt: true, hinweis: null });
  });

  it('liest eine englische Rechnung mit Tausenderpunkt-freiem Format', () => {
    const r = werteAusText('Example Cloud Inc\nInvoice Number INV-77\nDate: 2025-01-31\nSubtotal 50.42\nTotal 59.99\n');
    expect(r.werte).toEqual({ datum: '2025-01-31', betragCent: 5_999, aussteller: 'Example Cloud Inc', rechnungsnummer: 'INV-77' });
    expect(r.erkannt).toBe(true);
  });

  it('versteht Tausenderpunkte und Euro vor dem Betrag', () => {
    expect(werteAusText('Firma\nDatum 01.02.2025\nZu zahlen: € 1.234,56\n').werte.betragCent).toBe(123_456);
  });

  it('zwei verschiedene Gesamtbeträge: Betrag bleibt leer, nicht erkannt, Teilwerte bleiben', () => {
    const r = werteAusText('Firma\nRechnungsdatum 03.03.2025\nGesamt 10,00\nGesamt 20,00\n');
    expect(r.werte.betragCent).toBeNull();
    expect(r.werte.datum).toBe('2025-03-03');
    expect(r.erkannt).toBe(false);
    expect(r.hinweis).toBe('Datum oder Betrag nicht eindeutig');
  });

  it('ein Datum nach einem Betragsschlüsselwort ist kein Betrag', () => {
    const r = werteAusText('Firma\nRechnungsdatum 03.03.2025\nGesamtbetrag 119,00 EUR\nZu zahlen bis 15.03.2025\n');
    expect(r.werte.betragCent).toBe(11_900);
    expect(r.erkannt).toBe(true);
    expect(werteAusText('Firma\nDate: 2025-01-31\nTotal due by 03.03.2025\n').werte.betragCent).toBeNull();
  });

  it('Rechnungsdatum hat Vorrang vor Leistungsdatum; ungültige Daten zählen nicht', () => {
    expect(werteAusText('Firma\nLeistungsdatum 28.02.2025\nRechnungsdatum 03.03.2025\nTotal 1,00').werte.datum).toBe('2025-03-03');
    expect(werteAusText('Firma\nam 31.02.2025 und 05.03.2025\nTotal 1,00').werte.datum).toBe('2025-03-05');
  });

  it('ohne Schlüsselwort gilt das einzige Datum im Text', () => {
    expect(werteAusText('Firma\nBerlin, 07.04.2025\nSumme 5,00').werte.datum).toBe('2025-04-07');
    expect(werteAusText('Firma\n07.04.2025 bis 08.04.2025\nSumme 5,00').werte.datum).toBeNull();
  });
});

describe('liesTextebene', () => {
  it('liest Text aus einer echten PDF zeilenweise', async () => {
    const pdf = pdfMitZeilen(['Muster Software GmbH', 'Rechnungsnummer: R-2025-0042', 'Rechnungsdatum: 03.03.2025', 'Summe netto 100,00 EUR', 'Gesamtbetrag 119,00 EUR']);
    const r = await liesTextebene(pdf);
    expect(r.werte).toEqual({ datum: '2025-03-03', betragCent: 11_900, aussteller: 'Muster Software GmbH', rechnungsnummer: 'R-2025-0042' });
    expect(r.erkannt).toBe(true);
  });

  it('meldet beschädigte PDFs als nicht lesbar', async () => {
    const r = await liesTextebene(Buffer.from('%PDF-1.4\nkaputt'));
    expect(r).toEqual({ werte: { datum: null, betragCent: null, aussteller: null, rechnungsnummer: null }, erkannt: false, hinweis: 'PDF nicht lesbar (verschlüsselt oder beschädigt)' });
  });

  it('meldet PDFs ohne Text als Scan', async () => {
    const r = await liesTextebene(pdfMitZeilen([]));
    expect(r.hinweis).toBe('PDF ohne Textebene (Scan)');
    expect(r.erkannt).toBe(false);
  });
});
