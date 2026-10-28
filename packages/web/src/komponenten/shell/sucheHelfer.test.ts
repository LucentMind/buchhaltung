import type { Buchung, Konto } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { suche } from './sucheHelfer';

const konto = (nummer: string, name: string, typ: Konto['typ'] = 'aufwand'): Konto => ({ id: Number(nummer), nummer, name, typ, taxonomiePosition: null, aktiv: true });
const buchung = (id: number, datum: string, belegnummer: string, text: string, betragCent: number): Buchung => ({
  id, jahr: 2026, datum, belegnummer, text, herkunft: 'bankimport', abschlussSchritt: null, stornoFuerId: null, notiz: null,
  zeilen: [
    { id: id * 10, konto: '4806', kontoName: 'Wartung', seite: 'soll', betragCent, steuerschluessel: null, erzeugtDurchSteuer: false },
    { id: id * 10 + 1, konto: '1200', kontoName: 'Bank', seite: 'haben', betragCent, steuerschluessel: null, erzeugtDurchSteuer: false },
  ],
});

const konten = [konto('1200', 'Bank', 'aktiv'), konto('4806', 'Wartungskosten für Hard- und Software'), konto('4970', 'Nebenkosten des Geldverkehrs')];
const buchungen = [buchung(1, '2026-07-15', '2026-07-002', 'Beispiel Software GmbH · R-00002', 238_000), buchung(2, '2026-09-30', '2026-09-001', 'Kontoführung', 2_180), buchung(3, '2026-10-14', '2026-10-001', 'Muster Software Abo', 1_827)];

describe('suche', () => {
  it('braucht mindestens zwei Zeichen', () => {
    expect(suche('x', buchungen, konten)).toEqual([]);
  });

  it('findet Konten nach Nummer und Name, Buchungen nach Text', () => {
    expect(suche('wart', buchungen, konten).map((t) => t.titel)).toEqual(['4806 Wartungskosten für Hard- und Software']);
    const t = suche('beisp', buchungen, konten);
    expect(t).toEqual([{ schluessel: 'b1', titel: 'Beispiel Software GmbH · R-00002', unter: '15.07.2026 · 2026-07-002 · 2.380,00 €', ziel: '/buchen?beleg=1' }]);
  });

  it('findet Buchungen nach Belegnummer und Betrag, neueste zuerst', () => {
    expect(suche('2026-', buchungen, konten).map((t) => t.schluessel)).toEqual(['b3', 'b2', 'b1']);
    expect(suche('21,80', buchungen, konten).map((t) => t.schluessel)).toEqual(['b2']);
  });

  it('verlinkt Konten auf das Kontenblatt', () => {
    expect(suche('1200', buchungen, konten)[0]).toEqual({ schluessel: 'k1200', titel: '1200 Bank', unter: 'Aktivkonto', ziel: '/konten?konto=1200' });
  });
});
