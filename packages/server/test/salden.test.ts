import { describe, expect, it } from 'vitest';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { kontenblatt, kontostaende, saldenliste, saldoBis } from '../src/dienste/salden';
import { NichtGefundenFehler } from '../src/fehler';
import { testDb } from './helfer';

function aufbau() {
  const db = testDb();
  const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
  buchungen.erstellen({ art: 'manuell', datum: '2017-11-16', text: 'Einzahlung Stammkapital', zeilen: [
    { konto: '1200', seite: 'soll', betragCent: 2_500_000, steuerschluessel: null, erzeugtDurchSteuer: false },
    { konto: '0800', seite: 'haben', betragCent: 2_500_000, steuerschluessel: null, erzeugtDurchSteuer: false },
  ] }, 'migration');
  buchungen.erstellen({ art: 'einfach', vorlageId: null, datum: '2017-11-30', text: 'Kontoführung', richtung: 'ausgabe', bruttoCent: 465, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN' }, 'migration');
  buchungen.erstellen({ art: 'einfach', vorlageId: null, datum: '2018-01-17', text: 'Handelsregister', richtung: 'ausgabe', bruttoCent: 15_000, finanzkonto: '1200', gegenkonto: '4390', steuerschluessel: 'KEIN' }, 'migration');
  buchungen.erstellen({ art: 'einfach', vorlageId: null, datum: '2018-04-30', text: 'Software', richtung: 'ausgabe', bruttoCent: 8425, finanzkonto: '1200', gegenkonto: '0027', steuerschluessel: 'VST19' }, 'migration');
  return { db, buchungen };
}

describe('saldoBis', () => {
  it('Bilanzkonten summieren über Jahre, GuV-Konten nur im Jahr', () => {
    const { db } = aufbau();
    expect(saldoBis(db, '1200', '2017-12-31')).toBe(2_499_535);
    expect(saldoBis(db, '1200', '2018-12-31')).toBe(2_499_535 - 15_000 - 8425);
    expect(saldoBis(db, '0800', '2018-12-31')).toBe(-2_500_000);
    expect(saldoBis(db, '4970', '2017-12-31')).toBe(465);
    expect(saldoBis(db, '4970', '2018-12-31')).toBe(0);
    expect(saldoBis(db, '1576', '2018-12-31')).toBe(1345);
    expect(saldoBis(db, '1200', '2017-11-16')).toBe(2_500_000);
  });
  it('wirft bei unbekanntem Konto', () => {
    const { db } = aufbau();
    expect(() => saldoBis(db, '9999', '2018-12-31')).toThrow(NichtGefundenFehler);
  });
});

describe('saldenliste', () => {
  it('EB ist der Schlusssaldo des Vorjahres, GuV startet bei null', () => {
    const { db } = aufbau();
    const liste = saldenliste(db, 2018);
    const zeile = (k: string) => liste.find((z) => z.konto === k);
    expect(zeile('1200')).toEqual({ konto: '1200', name: 'Bank', typ: 'aktiv', ebCent: 2_499_535, sollCent: 0, habenCent: 23_425, saldoCent: 2_476_110 });
    expect(zeile('0800')).toMatchObject({ ebCent: -2_500_000, sollCent: 0, habenCent: 0, saldoCent: -2_500_000 });
    expect(zeile('4390')).toMatchObject({ ebCent: 0, sollCent: 15_000, habenCent: 0, saldoCent: 15_000 });
    expect(zeile('0027')).toMatchObject({ ebCent: 0, sollCent: 7080, saldoCent: 7080 });
    expect(zeile('1576')).toMatchObject({ ebCent: 0, sollCent: 1345, saldoCent: 1345 });
    expect(zeile('4970')).toBeUndefined();
    expect(liste.map((z) => z.konto)).toEqual([...liste.map((z) => z.konto)].sort());
  });
  it('Summe aller Salden: null im ersten Jahr; danach fehlt bis zur Ergebnisverwendung (Plan B) das Vorjahresergebnis', () => {
    const { db } = aufbau();
    const summe = (jahr: number) => saldenliste(db, jahr).reduce((s, z) => s + z.saldoCent, 0);
    expect(summe(2017)).toBe(0);
    // Der Verlust 2017 (465 Cent Aufwand) ist noch nicht auf 0860/0867 umgebucht, daher fehlt er in den EB-Werten 2018.
    expect(summe(2018)).toBe(-465);
  });
});

describe('kontenblatt', () => {
  it('zeigt EB, Bewegungen mit laufendem Saldo und Schlusssaldo', () => {
    const { db } = aufbau();
    const kb = kontenblatt(db, '1200', 2018);
    expect(kb.ebCent).toBe(2_499_535);
    expect(kb.zeilen.map((z) => [z.datum, z.sollCent, z.habenCent, z.laufendCent])).toEqual([
      ['2018-01-17', 0, 15_000, 2_484_535],
      ['2018-04-30', 0, 8425, 2_476_110],
    ]);
    expect(kb.schlussCent).toBe(2_476_110);
    expect(kb.zeilen[0]).toMatchObject({ belegnummer: '2018-01-001', text: 'Handelsregister' });
  });
});

describe('kontostaende', () => {
  it('liefert Bank und Kasse zum Stichtag', () => {
    const { db } = aufbau();
    expect(kontostaende(db, '2018-12-31')).toEqual([
      { konto: '1200', name: 'Bank', saldoCent: 2_476_110 },
      { konto: '1000', name: 'Kasse', saldoCent: 0 },
    ]);
  });
});
