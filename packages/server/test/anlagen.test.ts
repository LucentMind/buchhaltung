import type { AnlageEingabe } from '@buchhaltung/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { Anlagen, betroffeneJahre } from '../src/dienste/anlagen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { JahrGesperrtFehler, ValidierungsFehler } from '../src/fehler';
import { testDb } from './helfer';

const laptop: AnlageEingabe = {
  bezeichnung: 'Laptop', konto: '0490', afaKonto: '4830', anschaffungDatum: '2025-03-10', anschaffungCent: 120_000, nutzungsdauerMonate: 36,
  methode: 'linear', restwertCent: 0, abgangDatum: null, anschaffungsBuchungId: null, buchwertStartCent: null, buchwertStartJahr: null,
};

function aufbau() {
  const db = testDb();
  const jahre = new Geschaeftsjahre(db);
  return { db, jahre, anlagen: new Anlagen(db, jahre) };
}

describe('Anlagen', () => {
  it('legt an, listet mit Kontonamen, ändert und löscht', () => {
    const { anlagen } = aufbau();
    const a = anlagen.erstellen(laptop);
    expect(a).toMatchObject({ id: 1, bezeichnung: 'Laptop', konto: '0490', kontoName: 'Sonstige Betriebs- und Geschäftsausstattung', afaKonto: '4830', restwertCent: 0, buchwertStartCent: null });
    expect(anlagen.liste()).toHaveLength(1);
    expect(anlagen.aendern(a.id, { ...laptop, bezeichnung: 'Laptop Dell' }).bezeichnung).toBe('Laptop Dell');
    anlagen.loeschen(a.id);
    expect(anlagen.liste()).toEqual([]);
    expect(() => anlagen.hole(a.id)).toThrow(/nicht gefunden/);
  });

  it('prüft Kontotypen und die GWG-Grenze', () => {
    const { anlagen } = aufbau();
    expect(() => anlagen.erstellen({ ...laptop, afaKonto: '1200' })).toThrow(ValidierungsFehler);
    expect(() => anlagen.erstellen({ ...laptop, konto: '4970' })).toThrow(ValidierungsFehler);
    expect(() => anlagen.erstellen({ ...laptop, methode: 'gwg_sofort', anschaffungCent: 90_000 })).toThrow(/GWG/);
    expect(anlagen.erstellen({ ...laptop, methode: 'gwg_sofort', anschaffungCent: 65_000 }).methode).toBe('gwg_sofort');
  });

  it('respektiert die Jahressperre des Anschaffungsjahres', () => {
    const { anlagen, jahre } = aufbau();
    jahre.sicherstellen(2025);
    jahre.abschliessen(2025);
    expect(() => anlagen.erstellen(laptop)).toThrow(JahrGesperrtFehler);
  });

  it('liefert AfA-Plan, AfA-Soll je Jahr und Anlagenspiegel', () => {
    const { anlagen } = aufbau();
    const a = anlagen.erstellen(laptop);
    expect(anlagen.plan(a.id, 2028).map((j) => [j.jahr, j.monate, j.afaCent, j.buchwertEndeCent])).toEqual([
      [2025, 10, 33_333, 86_667], [2026, 12, 40_000, 46_667], [2027, 12, 40_000, 6667], [2028, 2, 6667, 0],
    ]);
    expect(anlagen.afaSoll(2025)).toEqual([
      { anlageId: a.id, bezeichnung: 'Laptop', afaCent: 33_333, zeilen: [
        { konto: '4830', seite: 'soll', betragCent: 33_333, steuerschluessel: null, erzeugtDurchSteuer: false },
        { konto: '0490', seite: 'haben', betragCent: 33_333, steuerschluessel: null, erzeugtDurchSteuer: false },
      ] },
    ]);
    expect(anlagen.afaSoll(2024)).toEqual([]);
    expect(anlagen.afaSoll(2029)).toEqual([]);
    expect(anlagen.anlagenspiegel(2025)).toEqual([
      { anlageId: a.id, bezeichnung: 'Laptop', konto: '0490', anschaffungDatum: '2025-03-10', anschaffungCent: 120_000, zugangCent: 120_000, abgangCent: 0,
        buchwertBeginnCent: 0, afaKumuliertBeginnCent: 0, afaJahrCent: 33_333, afaKumuliertEndeCent: 33_333, buchwertEndeCent: 86_667 },
    ]);
    expect(anlagen.anlagenspiegel(2026)[0]).toMatchObject({ zugangCent: 0, buchwertBeginnCent: 86_667, afaKumuliertBeginnCent: 33_333, afaJahrCent: 40_000, afaKumuliertEndeCent: 73_333, buchwertEndeCent: 46_667 });
    expect(anlagen.anlagenspiegel(2024)).toEqual([]);
  });

  it('Altanlage mit Startbuchwert erscheint ab dem Startjahr', () => {
    const { anlagen } = aufbau();
    anlagen.erstellen({ ...laptop, bezeichnung: 'Mobiltelefon', anschaffungDatum: '2017-12-05', anschaffungCent: 112_340, nutzungsdauerMonate: 36, buchwertStartCent: 0, buchwertStartJahr: 2025 });
    expect(anlagen.afaSoll(2025)).toEqual([]);
    expect(anlagen.anlagenspiegel(2025)[0]).toMatchObject({ zugangCent: 0, buchwertBeginnCent: 0, afaKumuliertBeginnCent: 112_340, afaJahrCent: 0, buchwertEndeCent: 0 });
    expect(anlagen.anlagenspiegel(2024)).toEqual([]);
  });

  it('Abgang: nach dem Abgangsjahr nicht mehr im Spiegel', () => {
    const { anlagen } = aufbau();
    anlagen.erstellen({ ...laptop, abgangDatum: '2026-03-15' });
    expect(anlagen.anlagenspiegel(2026)[0]).toMatchObject({ abgangCent: 120_000, afaJahrCent: 10_000, buchwertEndeCent: 76_667 });
    expect(anlagen.anlagenspiegel(2027)).toEqual([]);
  });

  it('Ändern prüft die Jahre, deren AfA sich ändert; Löschen alle Jahre mit AfA', () => {
    const { db, jahre, anlagen } = aufbau();
    const a = anlagen.erstellen(laptop);
    expect(betroffeneJahre(a)).toEqual([2025, 2026, 2027, 2028]);
    jahre.sicherstellen(2026);
    jahre.abschliessen(2026);
    expect(() => anlagen.aendern(a.id, { ...laptop, nutzungsdauerMonate: 48 })).toThrow(JahrGesperrtFehler);
    expect(() => anlagen.aendern(a.id, { ...laptop, afaKonto: '4840' })).toThrow(JahrGesperrtFehler);
    expect(anlagen.aendern(a.id, { ...laptop, bezeichnung: 'Notebook' }).bezeichnung).toBe('Notebook');
    expect(anlagen.aendern(a.id, { ...laptop, abgangDatum: '2027-06-30' }).abgangDatum).toBe('2027-06-30');
    expect(() => anlagen.loeschen(a.id)).toThrow(JahrGesperrtFehler);
    expect(db.prepare('SELECT COUNT(*) AS n FROM geschaeftsjahr WHERE jahr IN (2027, 2028)').get()).toEqual({ n: 0 });
  });

  it('Anlegen prüft auch das Startjahr einer Altanlage', () => {
    const { jahre, anlagen } = aufbau();
    jahre.sicherstellen(2024);
    jahre.abschliessen(2024);
    expect(() => anlagen.erstellen({ ...laptop, bezeichnung: 'Altgerät', anschaffungDatum: '2022-04-01', anschaffungCent: 300_000, nutzungsdauerMonate: 60, buchwertStartCent: 165_000, buchwertStartJahr: 2024 })).toThrow(JahrGesperrtFehler);
    expect(jahre.hole(2022)).toBeUndefined();
  });
});

describe('API Anlagen', () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    app = buildApp({ db: testDb() });
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
  });

  it('CRUD, AfA-Plan und Anlagenspiegel über HTTP', async () => {
    const neu = await app.inject({ method: 'POST', url: '/api/anlagen', payload: laptop });
    expect(neu.statusCode).toBe(201);
    const id = neu.json().id as number;
    expect((await app.inject({ method: 'GET', url: '/api/anlagen' })).json()).toHaveLength(1);
    const plan = await app.inject({ method: 'GET', url: `/api/anlagen/${id}/afa-plan?bis=2026` });
    expect(plan.json()).toHaveLength(2);
    const spiegel = await app.inject({ method: 'GET', url: '/api/auswertungen/anlagenspiegel?jahr=2025' });
    expect(spiegel.json()[0]).toMatchObject({ afaJahrCent: 33_333 });
    const ungueltig = await app.inject({ method: 'POST', url: '/api/anlagen', payload: { ...laptop, buchwertStartCent: 1 } });
    expect(ungueltig.statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: `/api/anlagen/${id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/api/anlagen/${id}` })).statusCode).toBe(404);
  });
});
