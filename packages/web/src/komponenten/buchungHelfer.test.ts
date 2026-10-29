import { describe, expect, it } from 'vitest';
import type { Buchung } from '@buchhaltung/shared';
import { buchungsBetrag, istAbschlussbuchung, vorbelegungAusUrl, vorbelegungsUrl } from './buchungHelfer';

const buchung = (felder: Partial<Buchung>): Buchung => ({
  id: 1, jahr: 2025, datum: '2025-12-31', belegnummer: 'B-1', text: 'Test', herkunft: 'manuell', abschlussSchritt: null, stornoFuerId: null, notiz: null,
  zeilen: [
    { id: 1, konto: '4970', kontoName: 'Nebenkosten des Geldverkehrs', seite: 'soll', betragCent: 3490, steuerschluessel: null, erzeugtDurchSteuer: false },
    { id: 2, konto: '1200', kontoName: 'Bank', seite: 'haben', betragCent: 3490, steuerschluessel: null, erzeugtDurchSteuer: false },
  ],
  ...felder,
});

describe('istAbschlussbuchung', () => {
  it('erkennt Buchungen aus dem Abschlussablauf', () => {
    expect(istAbschlussbuchung(buchung({ herkunft: 'abschluss', abschlussSchritt: 'afa' }))).toBe(true);
  });

  it('erkennt die Ergebnisübernahme migrierter Jahre', () => {
    expect(istAbschlussbuchung(buchung({ herkunft: 'migration', abschlussSchritt: 'ergebnis' }))).toBe(true);
  });

  it('lässt andere migrierte Buchungen bearbeitbar', () => {
    expect(istAbschlussbuchung(buchung({ herkunft: 'migration', abschlussSchritt: 'anpassung' }))).toBe(false);
  });

  it('lässt manuelle Buchungen bearbeitbar', () => {
    expect(istAbschlussbuchung(buchung({ herkunft: 'manuell' }))).toBe(false);
  });
});

describe('buchungsBetrag', () => {
  it('summiert die Soll-Zeilen ohne automatisch erzeugte Steuer', () => {
    const b = {
      id: 1, jahr: 2026, datum: '2026-09-14', belegnummer: '2026-09-003', text: 'Muster Hosting', herkunft: 'bankimport', abschlussSchritt: null, stornoFuerId: null, notiz: null,
      zeilen: [
        { id: 1, konto: '4806', kontoName: 'Wartung', seite: 'soll', betragCent: 21_390, steuerschluessel: 'RC19_EU', erzeugtDurchSteuer: false },
        { id: 2, konto: '1577', kontoName: 'Vorsteuer § 13b', seite: 'soll', betragCent: 4_064, steuerschluessel: null, erzeugtDurchSteuer: true },
        { id: 3, konto: '1787', kontoName: 'USt § 13b', seite: 'haben', betragCent: 4_064, steuerschluessel: null, erzeugtDurchSteuer: true },
        { id: 4, konto: '1200', kontoName: 'Bank', seite: 'haben', betragCent: 21_390, steuerschluessel: null, erzeugtDurchSteuer: false },
      ],
    } satisfies Buchung;
    expect(buchungsBetrag(b)).toBe(21_390);
  });
});

describe('Vorbelegung aus der URL', () => {
  it('liest nur gültige Werte', () => {
    expect(vorbelegungAusUrl(new URLSearchParams('neu=1&datum=2026-04-09&text=USt-Vorauszahlung%2003%2F2026&betrag=19,00&richtung=ausgabe&gegenkonto=1780'))).toEqual({
      datum: '2026-04-09', text: 'USt-Vorauszahlung 03/2026', betrag: '19,00', richtung: 'ausgabe', gegenkonto: '1780',
    });
    expect(vorbelegungAusUrl(new URLSearchParams('neu=1&datum=gestern&betrag=abc&richtung=quer&gegenkonto=17'))).toBeNull();
  });

  it('baut den Verweis und behält die übrigen Parameter der Seite', () => {
    expect(vorbelegungsUrl('/voranmeldung', '?zeitraum=03', { text: 'USt-Vorauszahlung 03/2026', betrag: '19,00', gegenkonto: '1780' }))
      .toBe('/voranmeldung?zeitraum=03&neu=1&text=USt-Vorauszahlung+03%2F2026&betrag=19%2C00&gegenkonto=1780');
  });
});
