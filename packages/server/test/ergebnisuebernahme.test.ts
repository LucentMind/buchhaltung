import type { FastifyInstance } from 'fastify';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { Abschluss } from '../src/dienste/abschluss';
import { Anlagen } from '../src/dienste/anlagen';
import { bilanz } from '../src/dienste/auswertungen';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { leseProtokoll } from '../src/dienste/protokoll';
import { saldenliste, saldoBis } from '../src/dienste/salden';
import { bucheAnpassung } from '../src/migration/anpassung';
import { betroffeneJahre, ergebnisUebernehmen } from '../src/migration/ergebnisuebernahme';
import { leseArchiv } from '../src/migration/excel';
import { importiereArchiv } from '../src/migration/import';
import { testDb } from './helfer';

const FIXTURE = fileURLToPath(new URL('./fixtures/archiv-beispiel.xls', import.meta.url));
const zeilen = leseArchiv(FIXTURE);

function aufbau() {
  const db = testDb();
  const jahre = new Geschaeftsjahre(db);
  const buchungen = new Buchungen(db, jahre);
  const abschluss = new Abschluss(db, jahre, buchungen, new Anlagen(db, jahre));
  importiereArchiv(db, zeilen, { jahre });
  bucheAnpassung(db, buchungen);
  return { db, jahre, buchungen, abschluss };
}

describe('Ergebnisübernahme für migrierte Jahre', () => {
  it('nennt die abgeschlossenen Archivjahre mit ihrem Ergebnis', () => {
    const { db } = aufbau();
    expect(betroffeneJahre(db)).toEqual([
      { jahr: 2021, status: 'abgeschlossen', ergebnisCent: -11_550 },
      { jahr: 2022, status: 'abgeschlossen', ergebnisCent: -36_350 },
    ]);
  });

  it('bucht Ergebnis und Verwendung je Jahr ohne Entsperren; Verlustvortrag 0868 zum 31.12.2023 = 510,00 €', () => {
    const { db, jahre, abschluss } = aufbau();
    const e = ergebnisUebernehmen(db, abschluss);
    expect(e.jahre).toEqual([2021, 2022]);
    expect(e.buchungen).toHaveLength(4);
    expect(e.buchungen.every((b) => b.herkunft === 'migration')).toBe(true);
    expect(saldoBis(db, '0868', '2023-12-31')).toBe(51_000);
    expect(saldoBis(db, '9990', '2022-12-31')).toBe(36_350);
    expect(saldoBis(db, '9990', '2023-01-01')).toBe(0);
    expect(saldoBis(db, '9990', '2023-12-31')).toBe(0);
    expect(saldenliste(db, 2023).reduce((s, z) => s + z.saldoCent, 0)).toBe(0);
    expect(bilanz(db, 2023).differenzCent).toBe(0);
    expect(jahre.hole(2022)?.status).toBe('abgeschlossen');
    expect(jahre.istGesperrt(2022)).toBe(true);
    expect(leseProtokoll(db, 2022).map((p) => p.aktion)).toEqual(['erstellt', 'erstellt', 'migriert']);
    expect(betroffeneJahre(db)).toEqual([]);
    expect(ergebnisUebernehmen(db, abschluss)).toEqual({ jahre: [], buchungen: [] });
  });

  it('danach zeigen die Archivjahre keine Fehler mehr; die offene USt-Verrechnung bleibt ein Hinweis', () => {
    const { db, abschluss } = aufbau();
    ergebnisUebernehmen(db, abschluss);
    for (const jahr of [2021, 2022]) {
      const st = abschluss.status(jahr);
      expect([jahr, st.pruefungen.filter((p) => p.grad === 'fehler').map((p) => p.text)]).toEqual([jahr, []]);
    }
    const ust2022 = abschluss.status(2022).schritte.find((s) => s.schritt === 'ust')!;
    expect(ust2022.status).toBe('offen');
    expect(ust2022.hinweis).toMatch(/Excel-Archiv/);
    expect(abschluss.status(2022).pruefungen.find((p) => p.code === 'SCHRITT_OFFEN')).toMatchObject({ grad: 'hinweis' });
  });

  it('Abschluss 2023 danach: Schritte entfallen außer Ergebnis und Verwendung; 0868 = 530,50 € zum 01.01.2024', () => {
    const { db, abschluss } = aufbau();
    ergebnisUebernehmen(db, abschluss);
    const vorher = abschluss.status(2023);
    expect(vorher.schritte.map((s) => [s.schritt, s.status])).toEqual([['afa', 'entfaellt'], ['ust', 'entfaellt'], ['rueckstellung', 'entfaellt'], ['ergebnis', 'offen'], ['verwendung', 'offen']]);
    expect(vorher.pruefungen.filter((p) => p.grad === 'fehler').map((p) => p.code)).toEqual(['SCHRITT_OFFEN', 'SCHRITT_OFFEN']);
    expect(abschluss.ausfuehren(2023, 'ergebnis')[0]!.zeilen.map((z) => [z.konto, z.seite, z.betragCent])).toEqual([['9990', 'soll', 2_050], ['4970', 'haben', 2_050]]);
    expect(abschluss.ausfuehren(2023, 'verwendung')[0]!.zeilen.map((z) => [z.konto, z.seite, z.betragCent])).toEqual([['0868', 'soll', 2_050], ['9990', 'haben', 2_050]]);
    const nachher = abschluss.status(2023);
    expect(nachher.abschliessbar).toBe(true);
    expect(nachher.bilanz.summeAktivaCent).toBe(2_446_950);
    expect(nachher.bilanz.passiva.find((p) => p.schluessel === 'EK')!.betragCent).toBe(2_446_950);
    expect(abschluss.abschliessen(2023).status).toBe('abgeschlossen');
    expect(saldoBis(db, '0868', '2024-01-01')).toBe(53_050);
    expect(saldoBis(db, '9990', '2024-01-01')).toBe(0);
    expect(saldenliste(db, 2024).reduce((s, z) => s + z.saldoCent, 0)).toBe(0);
  });

  it('deckt ein per Knopf abgeschlossenes 2023 mit ab', () => {
    const { db, jahre, abschluss } = aufbau();
    jahre.abschliessen(2023);
    expect(betroffeneJahre(db).map((j) => j.jahr)).toEqual([2021, 2022, 2023]);
    ergebnisUebernehmen(db, abschluss);
    expect(saldoBis(db, '0868', '2024-01-01')).toBe(53_050);
    expect(jahre.hole(2023)?.status).toBe('abgeschlossen');
  });

  it('lässt Jahre mit manuellen Buchungen aus', () => {
    const { db, jahre, buchungen, abschluss } = aufbau();
    buchungen.erstellen({ art: 'einfach', datum: '2023-12-30', text: 'Nachbuchung', richtung: 'ausgabe', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: null });
    jahre.abschliessen(2023);
    expect(betroffeneJahre(db).map((j) => j.jahr)).not.toContain(2023);
    expect(ergebnisUebernehmen(db, abschluss).jahre).toHaveLength(2);
  });
});

describe('API Ergebnisübernahme', () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    const { db } = aufbau();
    app = buildApp({ db });
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
  });

  it('listet, bucht und meldet im Dashboard', async () => {
    const vorher = await app.inject({ method: 'GET', url: '/api/dashboard?jahr=2024' });
    expect(vorher.json().ergebnisuebernahmeJahre).toEqual([2021, 2022]);
    const liste = await app.inject({ method: 'GET', url: '/api/migration/ergebnisuebernahme' });
    expect(liste.json()).toHaveLength(2);
    const res = await app.inject({ method: 'POST', url: '/api/migration/ergebnisuebernahme', payload: {} });
    expect(res.statusCode).toBe(201);
    expect(res.json().jahre).toHaveLength(2);
    const nachher = await app.inject({ method: 'GET', url: '/api/dashboard?jahr=2024' });
    expect(nachher.json().ergebnisuebernahmeJahre).toEqual([]);
  });
});
