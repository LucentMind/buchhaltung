import type { Rechnungsdaten } from '@buchhaltung/shared';

/** Entspricht inhaltlich der Papierkram-Rechnung R-00010, ergänzt um die Pflichtangaben. */
export function beispielDaten(x: Partial<Rechnungsdaten> = {}): Rechnungsdaten {
  return {
    art: 'rechnung', nummer: 'R-00012', bezugNummer: null, bezugDatum: null, rechnungsdatum: '2026-11-02', leistungVon: '2026-10-01', leistungBis: '2026-10-31', faelligAm: '2026-11-16',
    betreff: 'Projekt Android Software Development', kopftext: '', fusstext: '', zahlungstext: 'Bitte überweisen Sie den Rechnungsbetrag von 1.547,00 € bis zum 16.11.2026 unter Angabe der Rechnungsnummer R-00012 auf das unten genannte Konto.',
    preisart: 'netto', format: 'zugferd', kaeuferreferenz: null, versteuerung: 'ist',
    absender: {
      firma: 'Muster GmbH', strasse: 'Musterstraße', hausnummer: '13', plz: '80331', ort: 'München', steuernummer: '143/123/45678', ustId: 'DE999999999',
      registergericht: 'Amtsgericht München', handelsregisternummer: 'HRB 123456', geschaeftsfuehrer: 'Max Muster', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX',
      bank: 'Commerzbank', kontaktName: 'Max Muster', email: 'rechnung@muster-gmbh.de', telefon: '089 123456', website: '',
    },
    kunde: { nummer: 'K-00001', typ: 'unternehmen', name: 'Kundenfirma GmbH', zusatz: '', ansprechpartner: '', strasse: 'Kundenweg', hausnummer: '7', plz: '10115', ort: 'Berlin', email: 'buchhaltung@kundenfirma.de', ustId: 'DE123456789' },
    positionen: [{ pos: 1, artikelId: null, text: 'Android/AI Software Development Oktober', mengeMilli: 1000, einheit: 'C62', preisCent: 130_000, steuersatz: 19, befreiungsgrund: '', erloeskonto: '8400', nettoPreisCent: 130_000, nettoCent: 130_000, bruttoEingabeCent: null }],
    steuer: [{ satz: 19, nettoCent: 130_000, steuerCent: 24_700, befreiungsgrund: '' }],
    nettoCent: 130_000, steuerCent: 24_700, bruttoCent: 154_700,
    ...x,
  };
}
