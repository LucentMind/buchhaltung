import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { Abschluss } from '../src/dienste/abschluss';
import { Anlagen } from '../src/dienste/anlagen';
import { bilanz } from '../src/dienste/auswertungen';
import { Buchungen } from '../src/dienste/buchungen';
import { schreibeEinstellungen } from '../src/dienste/einstellungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { saldenliste, saldoBis } from '../src/dienste/salden';
import { JahrGesperrtFehler, ValidierungsFehler } from '../src/fehler';
import { testDb } from './helfer';

const zeile = (konto: string, seite: 'soll' | 'haben', betragCent: number) => ({ konto, seite, betragCent, steuerschluessel: null, erzeugtDurchSteuer: false });

/** Gewinnjahr 2025: Erlös 100.000 netto, Hosting 100 netto, Laptop 120.000 (AfA 33.333), USt-Vorauszahlung 100. */
function gewinnjahr() {
  const db = testDb();
  const jahre = new Geschaeftsjahre(db);
  const buchungen = new Buchungen(db, jahre);
  const anlagen = new Anlagen(db, jahre);
  const abschluss = new Abschluss(db, jahre, buchungen, anlagen);
  schreibeEinstellungen(db, { hebesatzProzent: 400, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: 2024 });
  buchungen.erstellen({ art: 'manuell', datum: '2025-01-02', text: 'Stammkapital', zeilen: [zeile('1200', 'soll', 2_500_000), zeile('0800', 'haben', 2_500_000)] });
  buchungen.erstellen({ art: 'einfach', datum: '2025-03-15', text: 'Erlös', richtung: 'einnahme', bruttoCent: 119_000, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'UST19', vorlageId: null });
  buchungen.erstellen({ art: 'einfach', datum: '2025-03-20', text: 'Hosting', richtung: 'ausgabe', bruttoCent: 119, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'VST19', vorlageId: null });
  buchungen.erstellen({ art: 'manuell', datum: '2025-03-10', text: 'Laptop', zeilen: [zeile('0490', 'soll', 120_000), zeile('1200', 'haben', 120_000)] });
  buchungen.erstellen({ art: 'einfach', datum: '2025-04-10', text: 'USt-Vorauszahlung', richtung: 'ausgabe', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '1780', steuerschluessel: 'KEIN', vorlageId: null });
  anlagen.erstellen({ bezeichnung: 'Laptop', konto: '0490', afaKonto: '4830', anschaffungDatum: '2025-03-10', anschaffungCent: 120_000, nutzungsdauerMonate: 36, methode: 'linear', restwertCent: 0, abgangDatum: null, anschaffungsBuchungId: null, buchwertStartCent: null, buchwertStartJahr: null });
  return { db, jahre, buchungen, anlagen, abschluss };
}

function verlustjahr() {
  const db = testDb();
  const jahre = new Geschaeftsjahre(db);
  const buchungen = new Buchungen(db, jahre);
  const abschluss = new Abschluss(db, jahre, buchungen, new Anlagen(db, jahre));
  buchungen.erstellen({ art: 'manuell', datum: '2025-01-02', text: 'Stammkapital', zeilen: [zeile('1200', 'soll', 2_500_000), zeile('0800', 'haben', 2_500_000)] });
  buchungen.erstellen({ art: 'einfach', datum: '2025-02-28', text: 'Bankgebühren', richtung: 'ausgabe', bruttoCent: 3490, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: null });
  return { db, jahre, buchungen, abschluss };
}

const statusVon = (a: Abschluss, jahr: number) => Object.fromEntries(a.status(jahr).schritte.map((s) => [s.schritt, s.status]));

describe('Abschluss: Soll je Schritt', () => {
  it('AfA, USt-Verrechnung und Ergebnis vor dem ersten Schritt', () => {
    const { abschluss } = gewinnjahr();
    expect(abschluss.soll(2025, 'afa')).toEqual([{ datum: '2025-12-31', text: 'AfA 2025: Laptop', anlageId: 1, zeilen: [zeile('4830', 'soll', 33_333), zeile('0490', 'haben', 33_333)] }]);
    expect(abschluss.soll(2025, 'ust')).toEqual([{ datum: '2025-12-31', text: 'Umsatzsteuer-Verrechnung 2025', zeilen: [
      zeile('1576', 'haben', 19), zeile('1776', 'soll', 19_000), zeile('1780', 'haben', 100), zeile('1790', 'haben', 18_881),
    ] }]);
    const ergebnis = abschluss.soll(2025, 'ergebnis')[0]!;
    expect(ergebnis.zeilen).toEqual([zeile('4950', 'haben', 100), zeile('8400', 'soll', 100_000), zeile('9990', 'haben', 99_900)]);
    expect(statusVon(abschluss, 2025)).toEqual({ afa: 'offen', ust: 'offen', rueckstellung: 'offen', ergebnis: 'offen', verwendung: 'offen' });
  });

  it('USt-Verrechnung schließt auch den innergemeinschaftlichen Erwerb 1574/1774', () => {
    const { db, buchungen, abschluss } = verlustjahr();
    buchungen.erstellen({ art: 'manuell', datum: '2025-05-02', text: 'Innergemeinschaftlicher Erwerb', zeilen: [zeile('4950', 'soll', 22_263), zeile('1574', 'soll', 4230), zeile('1774', 'haben', 4230), zeile('1200', 'haben', 22_263)] });
    buchungen.erstellen({ art: 'einfach', datum: '2025-03-20', text: 'Hosting', richtung: 'ausgabe', bruttoCent: 119, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'VST19', vorlageId: null });
    expect(abschluss.soll(2025, 'ust')).toEqual([{ datum: '2025-12-31', text: 'Umsatzsteuer-Verrechnung 2025', zeilen: [
      zeile('1574', 'haben', 4230), zeile('1576', 'haben', 19), zeile('1774', 'soll', 4230), zeile('1790', 'soll', 19),
    ] }]);
    abschluss.ausfuehren(2025, 'ust');
    expect(['1574', '1576', '1774'].map((k) => saldoBis(db, k, '2025-12-31'))).toEqual([0, 0, 0]);
    expect(saldoBis(db, '1790', '2025-12-31')).toBe(19);
    expect(statusVon(abschluss, 2025).ust).toBe('aktuell');
  });

  it('USt-Verrechnung schließt auch Reverse Charge 1577/1787', () => {
    const { buchungen, abschluss } = verlustjahr();
    buchungen.erstellen({ art: 'einfach', datum: '2025-06-12', text: 'Claude', richtung: 'ausgabe', bruttoCent: 1827, entgeltCent: 27, finanzkonto: '1200', gegenkonto: '4806', steuerschluessel: 'RC19_DRITT', vorlageId: null });
    expect(abschluss.soll(2025, 'ust')).toEqual([{ datum: '2025-12-31', text: 'Umsatzsteuer-Verrechnung 2025', zeilen: [zeile('1577', 'haben', 342), zeile('1787', 'soll', 342)] }]);
  });

  it('Reverse Charge bei einer Einnahme ist ein Validierungsfehler', () => {
    const { buchungen } = verlustjahr();
    expect(() => buchungen.erstellen({ art: 'einfach', datum: '2025-06-12', text: 'Falsch', richtung: 'einnahme', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'RC19_EU', vorlageId: null })).toThrow(ValidierungsFehler);
  });

  it('Verlustjahr: Rückstellung entfällt, Verwendung bucht den Verlust auf 0868', () => {
    const { abschluss } = verlustjahr();
    expect(abschluss.soll(2025, 'afa')).toEqual([]);
    expect(abschluss.soll(2025, 'ust')).toEqual([]);
    expect(abschluss.soll(2025, 'rueckstellung')).toEqual([]);
    expect(abschluss.soll(2025, 'verwendung')).toEqual([{ datum: '2026-01-01', text: 'Ergebnisverwendung 2025: Jahresfehlbetrag 34,90 €', zeilen: [zeile('0868', 'soll', 3490), zeile('9990', 'haben', 3490)] }]);
    expect(statusVon(abschluss, 2025)).toEqual({ afa: 'entfaellt', ust: 'entfaellt', rueckstellung: 'entfaellt', ergebnis: 'offen', verwendung: 'offen' });
    const h = abschluss.steuerHerleitung(2025);
    expect(h.steuern.summeCent).toBe(0);
    expect(h.steuern.kst.verlustvortragNeuCent).toBe(3490);
    expect(h.hinweise.length).toBeGreaterThan(0);
  });

  it('Verlust tilgt zuerst den Gewinnvortrag, Gewinn zuerst den Verlustvortrag', () => {
    const { abschluss, buchungen } = verlustjahr();
    buchungen.erstellen({ art: 'manuell', datum: '2025-01-03', text: 'Gewinnvortrag (Test)', zeilen: [zeile('1200', 'soll', 1000), zeile('0860', 'haben', 1000)] });
    expect(abschluss.soll(2025, 'verwendung')[0]!.zeilen).toEqual([zeile('0860', 'soll', 1000), zeile('0868', 'soll', 2490), zeile('9990', 'haben', 3490)]);
    const g = gewinnjahr();
    g.buchungen.erstellen({ art: 'manuell', datum: '2025-01-03', text: 'Verlustvortrag (Test)', zeilen: [zeile('0868', 'soll', 500), zeile('1200', 'haben', 500)] });
    g.abschluss.ausfuehren(2025, 'afa');
    g.abschluss.ausfuehren(2025, 'rueckstellung');
    // Ergebnis nach AfA und Rückstellung: 100.000 − 100 − 33.333 − 18.924 = 47.643; Soll-Zeile zuerst
    expect(g.abschluss.soll(2025, 'verwendung')[0]!.zeilen).toEqual([zeile('9990', 'soll', 47_643), zeile('0868', 'haben', 500), zeile('0860', 'haben', 47_143)]);
  });
});

describe('Abschluss: Ablauf, Status, Abschließen', () => {
  it('führt alle Schritte aus, die Rückstellung rechnet mit dem Ergebnis nach AfA', () => {
    const { db, abschluss, jahre } = gewinnjahr();
    abschluss.ausfuehren(2025, 'afa');
    abschluss.ausfuehren(2025, 'ust');
    const h = abschluss.steuerHerleitung(2025);
    expect(h.ergebnisCent).toBe(66_567);
    expect(h.steuern.kst).toMatchObject({ zvECent: 66_500, steuerCent: 9975, solzCent: 549 });
    expect(h.steuern.gewst).toMatchObject({ gewerbeertragCent: 60_000, messbetragCent: 2100, steuerCent: 8400 });
    const rueck = abschluss.ausfuehren(2025, 'rueckstellung');
    expect(rueck[0]!.zeilen).toMatchObject([zeile('2200', 'soll', 9975), zeile('2208', 'soll', 549), zeile('4320', 'soll', 8400), zeile('0955', 'haben', 18_924)]);
    expect(abschluss.steuerHerleitung(2025)).toMatchObject({ ergebnisCent: 47_643, nichtAbziehbarCent: 18_924 });
    expect(abschluss.schrittStatus(2025, 'rueckstellung').status).toBe('aktuell');
    abschluss.ausfuehren(2025, 'ergebnis');
    const verwendung = abschluss.ausfuehren(2025, 'verwendung');
    expect(verwendung[0]).toMatchObject({ jahr: 2026, datum: '2026-01-01', herkunft: 'abschluss', abschlussSchritt: 'verwendung' });
    expect(verwendung[0]!.zeilen).toMatchObject([zeile('9990', 'soll', 47_643), zeile('0860', 'haben', 47_643)]);
    const st = abschluss.status(2025);
    expect(st.schritte.map((s) => s.status)).toEqual(['aktuell', 'aktuell', 'aktuell', 'aktuell', 'aktuell']);
    expect(st.pruefungen.filter((p) => p.grad === 'fehler')).toEqual([]);
    expect(st.bilanz.differenzCent).toBe(0);
    expect(st.abschliessbar).toBe(true);
    expect(saldoBis(db, '9990', '2025-12-31')).toBe(-47_643);
    expect(saldoBis(db, '9990', '2026-01-01')).toBe(0);
    expect(saldenliste(db, 2026).reduce((s, z) => s + z.saldoCent, 0)).toBe(0);
    expect(abschluss.abschliessen(2025).status).toBe('abgeschlossen');
    expect(jahre.istGesperrt(2025)).toBe(true);
    expect(() => abschluss.ausfuehren(2025, 'ergebnis')).toThrow(JahrGesperrtFehler);
  });

  it('eine Nachbuchung macht Rückstellung, Ergebnis und Verwendung veraltet; Abschließen scheitert mit Gründen', () => {
    const { abschluss, buchungen, jahre } = gewinnjahr();
    for (const s of ['afa', 'ust', 'rueckstellung', 'ergebnis', 'verwendung'] as const) abschluss.ausfuehren(2025, s);
    abschluss.abschliessen(2025);
    jahre.entsperren(2025, 'Nachbuchung Bankgebühren', 2025);
    buchungen.erstellen({ art: 'einfach', datum: '2025-12-30', text: 'Bankgebühren', richtung: 'ausgabe', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: null });
    expect(statusVon(abschluss, 2025)).toEqual({ afa: 'aktuell', ust: 'aktuell', rueckstellung: 'veraltet', ergebnis: 'veraltet', verwendung: 'veraltet' });
    expect(jahre.hole(2025)?.status).toBe('geaendert_nach_abschluss');
    try {
      abschluss.abschliessen(2025);
      expect.fail('sollte werfen');
    } catch (e) {
      expect(e).toBeInstanceOf(ValidierungsFehler);
      expect((e as ValidierungsFehler).details).toMatchObject({
        gruende: ['rueckstellung', 'ergebnis', 'verwendung'].map(() => expect.stringMatching(/^Abschlussschritt „.+“ passt nicht mehr zu den Buchungen/)),
      });
    }
    for (const s of ['rueckstellung', 'ergebnis', 'verwendung'] as const) abschluss.ausfuehren(2025, s);
    expect(abschluss.status(2025).abschliessbar).toBe(true);
    expect(abschluss.vorhandene(2025, 'ergebnis')).toHaveLength(1);
    expect(abschluss.vorhandene(2025, 'verwendung')).toHaveLength(1);
    expect(abschluss.abschliessen(2025).status).toBe('abgeschlossen');
  });

  it('überschriebene Rückstellungsbeträge gelten als aktuell und stehen in der Buchung', () => {
    const { abschluss } = gewinnjahr();
    abschluss.ausfuehren(2025, 'afa');
    const b = abschluss.rueckstellungUeberschreiben(2025, { kstCent: 10_000, solzCent: 550, gewstCent: 8000 });
    expect(b[0]!.zeilen).toMatchObject([zeile('2200', 'soll', 10_000), zeile('2208', 'soll', 550), zeile('4320', 'soll', 8000), zeile('0955', 'haben', 18_550)]);
    expect(b[0]!.notiz).toBe('rueckstellung:ueberschrieben');
    const info = abschluss.schrittStatus(2025, 'rueckstellung');
    expect(info.status).toBe('aktuell');
    expect(info.hinweis).toMatch(/überschrieben/);
    // Überschriebene Steuern von 0 sind eine bewusste Entscheidung: der Schritt entfällt, statt den Abschluss als „offen“ zu blockieren.
    expect(abschluss.rueckstellungUeberschreiben(2025, { kstCent: 0, solzCent: 0, gewstCent: 0 })).toEqual([]);
    expect(abschluss.schrittStatus(2025, 'rueckstellung').status).toBe('entfaellt');
  });

  it('steuerlicher Verlustvortrag aus den Einstellungen wird als Kette fortgeschrieben', () => {
    const { db, abschluss } = gewinnjahr();
    schreibeEinstellungen(db, { hebesatzProzent: 400, verlustvortragKstCent: 612_345, verlustvortragGewstCent: 612_345, verlustvortragStandJahr: 2024 });
    abschluss.ausfuehren(2025, 'afa');
    const h = abschluss.steuerHerleitung(2025);
    expect(h).toMatchObject({ vortragKstVorCent: 612_345, vortragGewstVorCent: 612_345 });
    expect(h.steuern.kst).toMatchObject({ verlustabzugCent: 66_567, zvECent: 0, steuerCent: 0, verlustvortragNeuCent: 545_778 });
    expect(h.kette.map((k) => k.jahr)).toEqual([2025]);
    expect(abschluss.soll(2025, 'rueckstellung')).toEqual([]);
    expect(abschluss.schrittStatus(2025, 'rueckstellung')).toMatchObject({ status: 'entfaellt', hinweis: expect.stringMatching(/Kein positives/) });
  });
});

describe('API Abschluss', () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    const { db } = gewinnjahr();
    app = buildApp({ db });
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
  });

  it('Status, Schritte, Rückstellung, Prüfungen, Einstellungen, Abschließen, Sperre', async () => {
    const status = await app.inject({ method: 'GET', url: '/api/geschaeftsjahre/2025/abschluss' });
    expect(status.statusCode).toBe(200);
    expect(status.json().schritte).toHaveLength(5);
    expect(status.json().abschliessbar).toBe(false);
    expect((await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2025/abschliessen', payload: {} })).statusCode).toBe(400);
    for (const s of ['afa', 'ust', 'rueckstellung', 'ergebnis', 'verwendung']) {
      const res = await app.inject({ method: 'POST', url: `/api/geschaeftsjahre/2025/abschluss/${s}`, payload: {} });
      expect(res.statusCode).toBe(201);
    }
    expect((await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2025/abschluss/unsinn', payload: {} })).statusCode).toBe(400);
    const pruef = await app.inject({ method: 'GET', url: '/api/pruefungen?jahr=2025' });
    expect(pruef.json().filter((p: { grad: string }) => p.grad === 'fehler')).toEqual([]);
    const dashboard = await app.inject({ method: 'GET', url: '/api/dashboard?jahr=2025' });
    expect(dashboard.json().pruefungen).toEqual({ fehler: 0, hinweise: expect.any(Number) });
    expect(dashboard.json().ergebnisCent).toBe(47_643);
    const einstellungen = await app.inject({ method: 'PUT', url: '/api/einstellungen', payload: { hebesatzProzent: 410, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: 2024 } });
    expect(einstellungen.json().hebesatzProzent).toBe(410);
    expect((await app.inject({ method: 'GET', url: '/api/einstellungen' })).json().hebesatzProzent).toBe(410);
    const rueck = await app.inject({ method: 'PUT', url: '/api/geschaeftsjahre/2025/abschluss/rueckstellung', payload: { kstCent: 9975, solzCent: 549, gewstCent: 8610 } });
    expect(rueck.statusCode).toBe(200);
    const statusUrl = '/api/geschaeftsjahre/2025/abschluss';
    expect((await app.inject({ method: 'GET', url: statusUrl })).json().steuern.ueberschrieben).toEqual({ kstCent: 9975, solzCent: 549, gewstCent: 8610 });
    const zurueck = await app.inject({ method: 'DELETE', url: '/api/geschaeftsjahre/2025/abschluss/rueckstellung' });
    expect(zurueck.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: statusUrl })).json().steuern.ueberschrieben).toBeNull();
    await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2025/abschluss/ergebnis', payload: {} });
    await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2025/abschluss/verwendung', payload: {} });
    const abgeschlossen = await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2025/abschliessen', payload: {} });
    expect(abgeschlossen.statusCode).toBe(200);
    expect(abgeschlossen.json().status).toBe('abgeschlossen');
    const gesperrt = await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2025/abschluss/ergebnis', payload: {} });
    expect(gesperrt.statusCode).toBe(423);
  });
});
