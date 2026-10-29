import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { testDb } from './helfer';

let app: FastifyInstance;
const buche = async (datum: string, bruttoCent: number) => {
  const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: { art: 'einfach', vorlageId: null, datum, text: 'Rechnung', richtung: 'einnahme', bruttoCent, finanzkonto: '1200', gegenkonto: '8400', steuerschluessel: 'UST19' } });
  expect(res.statusCode).toBe(201);
};
const einrichten = async (jahr: number, zeitraum: 'monat' | 'quartal') =>
  expect((await app.inject({ method: 'PUT', url: `/api/ustva/${jahr}/einstellung`, payload: { zeitraum, dauerfrist: false, svzCent: null } })).statusCode).toBe(204);

beforeEach(async () => {
  app = buildApp({ db: testDb(), jetzt: () => Date.UTC(2026, 4, 20, 10) });
  await app.ready();
});
afterEach(async () => app.close());

describe('UStVA-Routen', () => {
  it('Einrichtung, Übermittlung, Detail und Zurücknehmen', async () => {
    await buche('2026-03-05', 11_900);
    expect((await app.inject({ method: 'GET', url: '/api/ustva/2026' })).json()).toMatchObject({ einstellung: null, zeitraeume: [] });
    await einrichten(2026, 'monat');
    const post = await app.inject({ method: 'POST', url: '/api/ustva/2026/03/abgaben', payload: { uebermitteltAm: '2026-04-09' } });
    expect(post.statusCode).toBe(201);
    expect(post.json()).toMatchObject({ version: 1, notiz: '', kz83Cent: 1_900 });
    expect((await app.inject({ method: 'GET', url: '/api/ustva/2026/03' })).json()).toMatchObject({ status: 'uebermittelt', faelligAm: '2026-04-10', hilfe: { zeitraum: '03', kz83Cent: 1_900 } });
    expect((await app.inject({ method: 'GET', url: '/api/ustva/2026' })).json().zeitraeume).toHaveLength(12);
    expect((await app.inject({ method: 'DELETE', url: '/api/ustva/2026/03/abgaben/letzte' })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/api/ustva/2026/03' })).json().status).toBe('ueberfaellig');
  });

  it('Fehler: unbekanntes Jahr 404, unpassender oder ungültiger Zeitraum 400', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/ustva/2031' })).statusCode).toBe(404);
    await buche('2026-03-05', 11_900);
    await einrichten(2026, 'quartal');
    expect((await app.inject({ method: 'GET', url: '/api/ustva/2026/03' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/ustva/2026/13' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/ustva/2026/einstellung', payload: { zeitraum: 'woche', dauerfrist: false, svzCent: null } })).statusCode).toBe(400);
  });

  it('lehnt ein Übermittlungsdatum, das kein ISO-Datum ist, mit 400 ab', async () => {
    await buche('2026-03-05', 11_900);
    await einrichten(2026, 'monat');
    for (const uebermitteltAm of ['09.04.2026', '2026-4-9', 'morgen', '2026-02-30']) {
      expect((await app.inject({ method: 'POST', url: '/api/ustva/2026/03/abgaben', payload: { uebermitteltAm } })).statusCode).toBe(400);
    }
    expect((await app.inject({ method: 'POST', url: '/api/ustva/2026/03/abgaben', payload: {} })).statusCode).toBe(400);
  });

  it('PDF je Zeitraum', async () => {
    await buche('2026-03-05', 11_900);
    await einrichten(2026, 'monat');
    const res = await app.inject({ method: 'GET', url: '/api/exporte/ustva/2026/03' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain('ustva-2026-03.pdf');
  });

  it('Jahres-Ausfüllhilfe nimmt das Vorauszahlungssoll aus den Voranmeldungen', async () => {
    await buche('2025-02-01', 11_900);
    await einrichten(2025, 'quartal');
    for (const z of ['41', '42', '43', '44']) expect((await app.inject({ method: 'POST', url: `/api/ustva/2025/${z}/abgaben`, payload: { uebermitteltAm: '2026-01-10' } })).statusCode).toBe(201);
    const h = (await app.inject({ method: 'GET', url: '/api/elster/ust/2025' })).json();
    const feld = (s: string) => h.felder.find((f: { schluessel: string }) => f.schluessel === s);
    expect(feld('ust.vorauszahlungen')).toMatchObject({ copy: '19,00' });
    expect(feld('ust.vorauszahlungen').herleitung).toMatch(/Summe Kz 83/);
    expect(feld('ust.verbleibend')).toMatchObject({ copy: '0,00' });
  });
});
