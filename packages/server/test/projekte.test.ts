// packages/server/test/projekte.test.ts
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { testDb } from './helfer';

let db: Db;
let app: FastifyInstance;
beforeEach(async () => {
  db = testDb();
  app = buildApp({ db, jetzt: () => Date.UTC(2026, 0, 15) });
  await app.ready();
});
afterEach(async () => app.close());

const send = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, ...(payload ? { payload } : {}) });
const projekt = async (name: string, kuerzel: string, x: object = {}) => {
  const res = await send('POST', '/api/projekte', { name, kuerzel, startDatum: '2025-01-01', ...x });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: number };
};
const buchung = async (gegenkonto = '4970', datum = '2026-01-10') => {
  const res = await send('POST', '/api/buchungen', { art: 'einfach', vorlageId: null, datum, text: 'Test', richtung: 'ausgabe', bruttoCent: 1_000, finanzkonto: '1200', gegenkonto, steuerschluessel: 'KEIN' });
  expect(res.statusCode, res.body).toBe(201);
  return (res.json() as { id: number }).id;
};

describe('Projekt-Stammdaten', () => {
  it('legt an, ändert und lehnt doppelte Namen und Kürzel ab', async () => {
    const a = await projekt('Alpha', 'AL');
    expect((await send('GET', '/api/projekte')).json()).toEqual([
      { id: a.id, name: 'Alpha', kuerzel: 'AL', ton: 1, beschreibung: '', status: 'aktiv', startDatum: '2025-01-01', endeDatum: null },
    ]);
    expect((await send('POST', '/api/projekte', { name: 'Alpha', kuerzel: 'A2', startDatum: '2025-01-01' })).statusCode).toBe(409);
    expect((await send('POST', '/api/projekte', { name: 'Beta', kuerzel: 'AL', startDatum: '2025-01-01' })).statusCode).toBe(409);
    const g = await send('PUT', `/api/projekte/${a.id}`, { name: 'Alpha', kuerzel: 'AL', ton: 3, status: 'ruhend', startDatum: '2025-01-01' });
    expect(g.json()).toMatchObject({ ton: 3, status: 'ruhend' });
  });

  it('löscht nur ohne Verweise und nennt sie sonst', async () => {
    const a = await projekt('Alpha', 'AL');
    const b = await buchung();
    await send('PUT', `/api/buchungen/${b}/projekt`, { projektId: a.id });
    const res = await send('DELETE', `/api/projekte/${a.id}`);
    expect(res.statusCode).toBe(409);
    expect(res.json().fehler.nachricht).toMatch(/1 Buchungen.*beendet/);
    await send('PUT', `/api/buchungen/${b}/projekt`, { projektId: null });
    expect((await send('DELETE', `/api/projekte/${a.id}`)).statusCode).toBe(204);
  });
});

describe('Zuordnen', () => {
  it('hängt einzeln um und liefert den neuen Stand', async () => {
    const a = await projekt('Alpha', 'AL');
    const b = await buchung();
    expect((await send('PUT', `/api/buchungen/${b}/projekt`, { projektId: a.id })).json()).toEqual({ buchungId: b, projektId: a.id });
    expect((await send('GET', `/api/buchungen/${b}`)).json().projektId).toBe(a.id);
    const ohne = await buchung('1360');
    const fehler = await send('PUT', `/api/buchungen/${ohne}/projekt`, { projektId: a.id });
    expect(fehler.statusCode).toBe(400);
    expect(fehler.json().fehler.nachricht).toMatch(/Erfolgskonto/);
  });

  it('Sammelzuordnung überspringt Buchungen ohne Erfolgskonto und zählt', async () => {
    const a = await projekt('Alpha', 'AL');
    const ids = [await buchung(), await buchung('4950'), await buchung('1360')];
    expect((await send('POST', '/api/projekte/zuordnen', { buchungIds: ids, projektId: a.id })).json()).toEqual({ zugeordnet: 2, unveraendert: 0, ohneErfolgskonto: 1 });
    expect((await send('POST', '/api/projekte/zuordnen', { buchungIds: ids, projektId: a.id })).json()).toEqual({ zugeordnet: 0, unveraendert: 2, ohneErfolgskonto: 1 });
    expect(db.prepare(`SELECT COUNT(*) AS n FROM projekt_verlauf WHERE quelle = 'sammel'`).get()).toEqual({ n: 2 });
    const beta = await projekt('Beta', 'BE', { status: 'beendet' });
    expect((await send('POST', '/api/projekte/zuordnen', { buchungIds: ids, projektId: beta.id })).statusCode).toBe(400);
  });

  it('Ergebnisbuchung des Jahresabschlusses ist nicht zuordenbar (einzeln und Sammel)', async () => {
    const a = await projekt('Alpha', 'AL');
    const normal = await buchung();
    const abschluss = await buchung('4950');
    db.prepare(`UPDATE buchung SET abschluss_schritt = 'ergebnis' WHERE id = ?`).run(abschluss);
    const einzeln = await send('PUT', `/api/buchungen/${abschluss}/projekt`, { projektId: a.id });
    expect(einzeln.statusCode).toBe(400);
    expect(einzeln.json().fehler.nachricht).toMatch(/Erfolgskonto/);
    expect((await send('POST', '/api/projekte/zuordnen', { buchungIds: [normal, abschluss], projektId: a.id })).json()).toEqual({ zugeordnet: 1, unveraendert: 0, ohneErfolgskonto: 1 });
  });
});

describe('Kontokategorien und Startjahr', () => {
  it('überschreibt die Kategorie eines Kontos und setzt sie zurück', async () => {
    const vorher = ((await send('GET', '/api/konten/kategorien')).json() as { konto: string; kategorie: string; ueberschrieben: boolean }[]).find((k) => k.konto === '4970');
    expect(vorher).toMatchObject({ kategorie: 'bank', ueberschrieben: false });
    expect((await send('PUT', '/api/konten/4970/kategorie', { kategorie: 'beratung' })).json()).toMatchObject({ konto: '4970', standard: 'bank', kategorie: 'beratung', ueberschrieben: true });
    expect((await send('PUT', '/api/konten/4970/kategorie', { kategorie: null })).json()).toMatchObject({ kategorie: 'bank', ueberschrieben: false });
    expect((await send('PUT', '/api/konten/1200/kategorie', { kategorie: 'bank' })).statusCode).toBe(400);
  });

  it('Umlage-Startjahr: Standard erstes Geschäftsjahr, änderbar', async () => {
    db.prepare('DELETE FROM geschaeftsjahr WHERE id NOT IN (SELECT geschaeftsjahr_id FROM buchung)').run();
    expect((await send('GET', '/api/einstellungen/projekte')).json()).toEqual({ umlageStartjahr: new Date().getFullYear() });
    db.prepare("INSERT INTO geschaeftsjahr (jahr, status) VALUES (2024, 'offen'), (2023, 'offen')").run();
    expect((await send('GET', '/api/einstellungen/projekte')).json()).toEqual({ umlageStartjahr: 2023 });
    expect((await send('PUT', '/api/einstellungen/projekte', { umlageStartjahr: 2026 })).json()).toEqual({ umlageStartjahr: 2026 });
    expect((await send('GET', '/api/einstellungen/projekte')).json()).toEqual({ umlageStartjahr: 2026 });
  });
});
