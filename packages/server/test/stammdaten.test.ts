import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { leseStammdaten, schreibeStammdaten, versteuerungSperre } from '../src/dienste/stammdaten';
import { MUSTER_STAMMDATEN, setzeMusterStammdaten, testDb } from './helfer';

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

describe('Versteuerungsart', () => {
  it('Standard ist, Wechsel möglich ohne Rechnungen und Voranmeldungen', () => {
    const db = testDb();
    setzeMusterStammdaten(db);
    expect(leseStammdaten(db).versteuerung).toBe('ist');
    expect(schreibeStammdaten(db, { ...leseStammdaten(db), versteuerung: 'soll' }, '2026-11-02').versteuerung).toBe('soll');
  });

  it('gesperrt, sobald im laufenden Jahr eine Rechnung festgeschrieben oder eine Voranmeldung übermittelt ist', () => {
    const db = testDb();
    setzeMusterStammdaten(db);
    db.prepare(`INSERT INTO ustva_abgabe (jahr, zeitraum, version, uebermittelt_am, kennzahlen_json, kz83_cent, erstellt_am) VALUES (2026, '09', 1, '2026-10-09', '{}', 0, '2026-10-09')`).run();
    expect(versteuerungSperre(db, '2026-11-02')).toMatch(/2026/);
    expect(() => schreibeStammdaten(db, { ...leseStammdaten(db), versteuerung: 'soll' }, '2026-11-02')).toThrow(/Jahreswechsel/);
    expect(versteuerungSperre(db, '2027-01-02')).toBeNull();
    // Andere Felder bleiben änderbar.
    expect(schreibeStammdaten(db, { ...leseStammdaten(db), finanzamt: 'München' }, '2026-11-02').finanzamt).toBe('München');
  });
});
