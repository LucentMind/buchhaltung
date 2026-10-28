import { describe, expect, it } from 'vitest';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { bilanzSalden, guvSalden, jahresergebnis, saldenliste, saldoBis } from '../src/dienste/salden';
import { testDb } from './helfer';

function aufbau() {
  const db = testDb();
  const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
  buchungen.erstellen({ art: 'einfach', datum: '2025-02-28', text: 'Bankgebühren', richtung: 'ausgabe', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: null });
  buchungen.erstellen({ art: 'einfach', datum: '2025-03-31', text: 'Erlös', richtung: 'einnahme', bruttoCent: 1190, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'UST19', vorlageId: null });
  // Umsatzsteuer-Verrechnung und Ergebnisbuchung wie vom Abschlussablauf erzeugt
  buchungen.erstellen({ art: 'manuell', datum: '2025-12-31', text: 'USt-Verrechnung 2025', zeilen: [
    { konto: '1776', seite: 'soll', betragCent: 190, steuerschluessel: null, erzeugtDurchSteuer: false },
    { konto: '1790', seite: 'haben', betragCent: 190, steuerschluessel: null, erzeugtDurchSteuer: false },
  ] }, 'abschluss', 'ust');
  buchungen.erstellen({ art: 'manuell', datum: '2025-12-31', text: 'Abschluss 2025', zeilen: [
    { konto: '4970', seite: 'haben', betragCent: 100, steuerschluessel: null, erzeugtDurchSteuer: false },
    { konto: '8400', seite: 'soll', betragCent: 1000, steuerschluessel: null, erzeugtDurchSteuer: false },
    { konto: '9990', seite: 'haben', betragCent: 900, steuerschluessel: null, erzeugtDurchSteuer: false },
  ] }, 'abschluss', 'ergebnis');
  return { db, buchungen };
}

describe('guvSalden und jahresergebnis', () => {
  it('ignorieren die Ergebnisbuchung, die Saldenliste nicht', () => {
    const { db } = aufbau();
    expect(guvSalden(db, 2025)).toEqual([
      { konto: '4970', name: 'Nebenkosten des Geldverkehrs', typ: 'aufwand', saldoCent: 100 },
      { konto: '8400', name: 'Erlöse 19 % USt', typ: 'ertrag', saldoCent: -1000 },
    ]);
    expect(jahresergebnis(db, 2025)).toBe(900);
    expect(jahresergebnis(db, 2024)).toBe(0);
    const liste = saldenliste(db, 2025);
    expect(liste.find((z) => z.konto === '4970')).toMatchObject({ sollCent: 100, habenCent: 100, saldoCent: 0 });
    expect(liste.find((z) => z.konto === '9990')).toMatchObject({ saldoCent: -900 });
    expect(liste.reduce((s, z) => s + z.saldoCent, 0)).toBe(0);
  });
});

describe('bilanzSalden', () => {
  it('liefert kumulierte Salden der Bilanzkonten inklusive 9990', () => {
    const { db } = aufbau();
    const salden = bilanzSalden(db, '2025-12-31');
    expect(salden.map((s) => [s.konto, s.saldoCent])).toEqual([['1200', 1090], ['1790', -190], ['9990', -900]]);
    expect(salden.every((s) => s.typ !== 'aufwand' && s.typ !== 'ertrag')).toBe(true);
    expect(bilanzSalden(db, '2025-06-30').map((s) => [s.konto, s.saldoCent])).toEqual([['1200', 1090], ['1776', -190]]);
  });
});

describe('saldoBis mit ohneSchrittImJahr', () => {
  it('lässt die Buchungen eines Abschlussschritts im Jahr weg', () => {
    const { db } = aufbau();
    expect(saldoBis(db, '1776', '2025-12-31')).toBe(0);
    expect(saldoBis(db, '1776', '2025-12-31', { ohneSchrittImJahr: { schritt: 'ust', jahr: 2025 } })).toBe(-190);
    expect(saldoBis(db, '1776', '2025-12-31', { ohneSchrittImJahr: { schritt: 'ust', jahr: 2024 } })).toBe(0);
  });
});
