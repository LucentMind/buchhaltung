import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { bilanz, guv, ustUebersicht } from '../src/dienste/auswertungen';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { testDb } from './helfer';

function aufbau() {
  const db = testDb();
  const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
  buchungen.erstellen({ art: 'manuell', datum: '2025-01-02', text: 'Stammkapital', zeilen: [
    { konto: '1200', seite: 'soll', betragCent: 2_500_000, steuerschluessel: null, erzeugtDurchSteuer: false },
    { konto: '0800', seite: 'haben', betragCent: 2_500_000, steuerschluessel: null, erzeugtDurchSteuer: false },
  ] });
  buchungen.erstellen({ art: 'einfach', datum: '2025-03-15', text: 'Erlös', richtung: 'einnahme', bruttoCent: 1190, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'UST19', vorlageId: null });
  buchungen.erstellen({ art: 'einfach', datum: '2025-03-20', text: 'Hosting', richtung: 'ausgabe', bruttoCent: 119, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'VST19', vorlageId: null });
  buchungen.erstellen({ art: 'einfach', datum: '2025-04-10', text: 'USt-Vorauszahlung', richtung: 'ausgabe', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '1780', steuerschluessel: 'KEIN', vorlageId: null });
  return { db, buchungen };
}

describe('bilanz', () => {
  it('geht auf und zeigt das berechnete Jahresergebnis', () => {
    const { db } = aufbau();
    const b = bilanz(db, 2025);
    expect(b.stichtag).toBe('2025-12-31');
    expect(b.jahresergebnisCent).toBe(900);
    expect(b.differenzCent).toBe(0);
    expect(b.summeAktivaCent).toBe(2_500_000 + 1190 - 119 - 100 + 19 + 100);
    expect(b.passiva.find((p) => p.schluessel === 'EK')!.betragCent).toBe(2_500_900);
    expect(b.passiva.find((p) => p.schluessel === 'VERB')!.betragCent).toBe(190);
  });
});

describe('guv', () => {
  it('liefert Umsatzerlöse und sonstige Aufwendungen', () => {
    const { db } = aufbau();
    const g = guv(db, 2025);
    expect(g.posten.find((p) => p.schluessel === 'UMSATZ')!.betragCent).toBe(1000);
    expect(g.posten.find((p) => p.schluessel === 'SONST_AUFWAND')!.betragCent).toBe(100);
    expect(g.jahresergebnisCent).toBe(900);
  });
});

describe('ustUebersicht', () => {
  it('Umsätze je Satz, Vorsteuer, Vorauszahlungen, Zahllast; die Verrechnungsbuchung ändert nichts', () => {
    const { db, buchungen } = aufbau();
    const vorher = ustUebersicht(db, 2025);
    expect(vorher.umsaetze).toEqual([
      { code: 'UST19', satzProzent: 19, nettoCent: 1000, steuerCent: 190 },
      { code: 'UST7', satzProzent: 7, nettoCent: 0, steuerCent: 0 },
      { code: 'FREI', satzProzent: 0, nettoCent: 0, steuerCent: 0 },
    ]);
    expect(vorher).toMatchObject({ umsatzsteuerCent: 190, vorsteuerCent: 19, vorauszahlungenCent: 100, zahllastCent: 71, verrechnetCent: 0 });
    expect(vorher.konten.map((k) => [k.konto, k.saldoCent])).toEqual([['1576', 19], ['1776', -190], ['1780', 100]]);
    buchungen.erstellen({ art: 'manuell', datum: '2025-12-31', text: 'USt-Verrechnung', zeilen: [
      { konto: '1776', seite: 'soll', betragCent: 190, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1576', seite: 'haben', betragCent: 19, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1780', seite: 'haben', betragCent: 100, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1790', seite: 'haben', betragCent: 71, steuerschluessel: null, erzeugtDurchSteuer: false },
    ] }, 'abschluss', 'ust');
    const nachher = ustUebersicht(db, 2025);
    expect(nachher).toMatchObject({ umsatzsteuerCent: 190, vorsteuerCent: 19, vorauszahlungenCent: 100, zahllastCent: 71, verrechnetCent: -71 });
    expect(nachher.konten.map((k) => [k.konto, k.saldoCent])).toEqual([['1790', -71]]);
  });

  it('Vorsteuer 7 % liegt auf 1571 und zählt zur Vorsteuer', () => {
    const { db, buchungen } = aufbau();
    buchungen.erstellen({ art: 'einfach', datum: '2025-05-02', text: 'Fachbuch', richtung: 'ausgabe', bruttoCent: 107, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'VST7', vorlageId: null });
    const u = ustUebersicht(db, 2025);
    expect(u).toMatchObject({ vorsteuerCent: 19 + 7, zahllastCent: 71 - 7 });
    expect(u.konten.map((k) => [k.konto, k.saldoCent])).toEqual([['1571', 7], ['1576', 19], ['1776', -190], ['1780', 100]]);
  });

  it('innergemeinschaftlicher Erwerb erhöht Umsatzsteuer und Vorsteuer gleich; die Zahllast bleibt', () => {
    const { db, buchungen } = aufbau();
    buchungen.erstellen({ art: 'manuell', datum: '2025-05-02', text: 'Innergemeinschaftlicher Erwerb', zeilen: [
      { konto: '4950', seite: 'soll', betragCent: 22_263, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1574', seite: 'soll', betragCent: 4230, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1774', seite: 'haben', betragCent: 4230, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1200', seite: 'haben', betragCent: 22_263, steuerschluessel: null, erzeugtDurchSteuer: false },
    ] });
    const u = ustUebersicht(db, 2025);
    expect(u).toMatchObject({ igErwerbSteuerCent: 4230, umsatzsteuerCent: 190 + 4230, vorsteuerCent: 19 + 4230, vorauszahlungenCent: 100, zahllastCent: 71 });
    expect(u.konten.map((k) => [k.konto, k.saldoCent])).toEqual([['1574', 4230], ['1576', 19], ['1774', -4230], ['1776', -190], ['1780', 100]]);
  });

  it('Reverse Charge EU und Drittland getrennt; die Zahllast bleibt', () => {
    const { db, buchungen } = aufbau();
    buchungen.erstellen({ art: 'einfach', datum: '2025-06-12', text: 'Claude', richtung: 'ausgabe', bruttoCent: 1827, entgeltCent: 27, finanzkonto: '1200', gegenkonto: '4806', steuerschluessel: 'RC19_DRITT', vorlageId: null });
    buchungen.erstellen({ art: 'einfach', datum: '2025-09-14', text: 'OpenAI', richtung: 'ausgabe', bruttoCent: 10_000, finanzkonto: '1200', gegenkonto: '4806', steuerschluessel: 'RC19_EU', vorlageId: null });
    const u = ustUebersicht(db, 2025);
    expect(u.reverseCharge).toEqual({ eu: { nettoCent: 10_000, steuerCent: 1900 }, drittland: { nettoCent: 1800, steuerCent: 342 } });
    expect(u).toMatchObject({ umsatzsteuerCent: 190 + 1900 + 342, vorsteuerCent: 19 + 1900 + 342, zahllastCent: 71 });
    expect(u.konten.map((k) => [k.konto, k.saldoCent])).toEqual([['1576', 19], ['1577', 2242], ['1776', -190], ['1780', 100], ['1787', -2242]]);
  });
});

describe('API Auswertungen', () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    app = buildApp({ db: testDb() });
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
  });
  it('liefert Bilanz, GuV und USt-Übersicht', async () => {
    for (const art of ['bilanz', 'guv', 'ust']) {
      const res = await app.inject({ method: 'GET', url: `/api/auswertungen/${art}?jahr=2025` });
      expect(res.statusCode).toBe(200);
    }
    expect((await app.inject({ method: 'GET', url: '/api/auswertungen/bilanz' })).statusCode).toBe(400);
  });
});
