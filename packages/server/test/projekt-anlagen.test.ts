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

const json = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json();
};
const projektVon = (buchungId: number) => (db.prepare('SELECT projekt_id FROM buchung_projekt WHERE buchung_id = ?').get(buchungId) as { projekt_id: number } | undefined)?.projekt_id ?? null;

async function aufbau() {
  const alpha = (await json('POST', '/api/projekte', { name: 'Alpha', kuerzel: 'AL', startDatum: '2025-01-01' })).id as number;
  const kauf = await json('POST', '/api/buchungen', { art: 'einfach', vorlageId: null, datum: '2025-03-05', text: 'Notebook', richtung: 'ausgabe', bruttoCent: 142_800, finanzkonto: '1200', gegenkonto: '0490', steuerschluessel: 'VST19' });
  const anlage = await json('POST', '/api/anlagen', { bezeichnung: 'Notebook', konto: '0490', afaKonto: '4830', anschaffungDatum: '2025-03-05', anschaffungCent: 120_000, nutzungsdauerMonate: 36, methode: 'linear', anschaffungsBuchungId: kauf.id });
  return { alpha, anlage: anlage as { id: number } };
}

describe('Anlagen und AfA', () => {
  it('Abschlussschritt afa verknüpft die Buchung mit der Anlage und übernimmt deren Projekt', async () => {
    const { alpha, anlage } = await aufbau();
    expect((await json('PUT', `/api/anlagen/${anlage.id}/projekt`, { projektId: alpha })).projektId).toBe(alpha);
    const [afa] = await json('POST', '/api/geschaeftsjahre/2025/abschluss/afa', {});
    expect(db.prepare('SELECT anlage_id FROM anlage_afa_buchung WHERE buchung_id = ?').get(afa.id)).toEqual({ anlage_id: anlage.id });
    expect(projektVon(afa.id)).toBe(alpha);
  });

  it('Projekt der Anlage nachträglich: verknüpfte AfA geht mit, ältere ohne Bezug über „AfA umhängen“', async () => {
    const { alpha, anlage } = await aufbau();
    const [afa] = await json('POST', '/api/geschaeftsjahre/2025/abschluss/afa', {});
    db.prepare('DELETE FROM anlage_afa_buchung').run(); // Stand vor Migration 0012
    await json('PUT', `/api/anlagen/${anlage.id}/projekt`, { projektId: alpha });
    expect(projektVon(afa.id)).toBeNull();
    expect(await json('POST', `/api/projekte/${alpha}/afa-umhaengen`, { jahr: 2025 })).toEqual({ umgehaengt: 1, ohneTreffer: [] });
    expect(projektVon(afa.id)).toBe(alpha);
    expect(db.prepare('SELECT anlage_id FROM anlage_afa_buchung WHERE buchung_id = ?').get(afa.id)).toEqual({ anlage_id: anlage.id });
    await json('PUT', `/api/anlagen/${anlage.id}/projekt`, { projektId: null });
    expect(projektVon(afa.id)).toBeNull();
  });

  it('meldet Anlagen ohne eindeutige AfA-Buchung', async () => {
    const { alpha, anlage } = await aufbau();
    await json('PUT', `/api/anlagen/${anlage.id}/projekt`, { projektId: alpha });
    expect(await json('POST', `/api/projekte/${alpha}/afa-umhaengen`, { jahr: 2025 })).toEqual({ umgehaengt: 0, ohneTreffer: ['Notebook'] });
  });

  it('überspringt Anlagen, für die im Jahr keine AfA fällig ist, ohne sie zu melden', async () => {
    const { alpha, anlage } = await aufbau();
    await json('PUT', `/api/anlagen/${anlage.id}/projekt`, { projektId: alpha });
    expect(await json('POST', `/api/projekte/${alpha}/afa-umhaengen`, { jahr: 2024 })).toEqual({ umgehaengt: 0, ohneTreffer: [] });
  });

  it('GWG: die Anschaffungsbuchung mit Aufwandszeile geht mit', async () => {
    const alpha = (await json('POST', '/api/projekte', { name: 'Alpha', kuerzel: 'AL', startDatum: '2025-01-01' })).id as number;
    await json('POST', '/api/konten', { nummer: '4855', name: 'Sofortabschreibung GWG', typ: 'aufwand' });
    const kauf = await json('POST', '/api/buchungen', { art: 'einfach', vorlageId: null, datum: '2025-04-01', text: 'Monitor', richtung: 'ausgabe', bruttoCent: 35_700, finanzkonto: '1200', gegenkonto: '4855', steuerschluessel: 'VST19' });
    const anlage = await json('POST', '/api/anlagen', { bezeichnung: 'Monitor', konto: '0490', afaKonto: '4855', anschaffungDatum: '2025-04-01', anschaffungCent: 30_000, nutzungsdauerMonate: 12, methode: 'gwg_sofort', anschaffungsBuchungId: kauf.id });
    await json('PUT', `/api/anlagen/${anlage.id}/projekt`, { projektId: alpha });
    expect(projektVon(kauf.id)).toBe(alpha);
  });
});
