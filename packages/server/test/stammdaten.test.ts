import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { leseStammdaten } from '../src/dienste/stammdaten';
import { MUSTER_STAMMDATEN, testDb } from './helfer';

let app: FastifyInstance;
let db: Db;
beforeEach(async () => {
  db = testDb();
  app = buildApp({ db });
  await app.ready();
});
afterEach(async () => {
  await app.close();
});

describe('Stammdaten', () => {
  it('liest die leere Vorbelegung', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/stammdaten' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ firma: '', rechtsform: 'GmbH', steuernummer: '', steuerlicheBeratung: false });
  });

  it('speichert alle Felder', async () => {
    const neu = { ...MUSTER_STAMMDATEN, ustId: 'DE123456789', steuerlicheBeratung: true, angabenUnterBilanz: 'Keine.' };
    const res = await app.inject({ method: 'PUT', url: '/api/stammdaten', payload: neu });
    expect(res.statusCode).toBe(200);
    expect(leseStammdaten(db)).toEqual(neu);
  });

  it('lehnt ungültige Steuernummer, PLZ und leere Firma ab', async () => {
    const put = (payload: object) => app.inject({ method: 'PUT', url: '/api/stammdaten', payload });
    expect((await put({ ...MUSTER_STAMMDATEN, steuernummer: '123' })).statusCode).toBe(400);
    expect((await put({ ...MUSTER_STAMMDATEN, plz: '8033' })).statusCode).toBe(400);
    expect((await put({ ...MUSTER_STAMMDATEN, firma: '' })).statusCode).toBe(400);
  });
});
