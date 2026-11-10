import type { FastifyInstance } from 'fastify';
import { expect } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { testDb } from './helfer';

export async function projektApp(): Promise<{ app: FastifyInstance; db: Db }> {
  const db = testDb();
  const app = buildApp({ db, jetzt: () => Date.UTC(2026, 5, 30) });
  await app.ready();
  return { app, db };
}

export async function json<T = any>(app: FastifyInstance, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}) });
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json() as T;
}

export interface Buchen { datum: string; gegenkonto: string; richtung: 'einnahme' | 'ausgabe'; bruttoCent: number; steuerschluessel?: string; projektId?: number | null; text?: string }

export async function buche(app: FastifyInstance, b: Buchen): Promise<number> {
  const { steuerschluessel = 'KEIN', text = 'Test', ...rest } = b;
  return (await json<{ id: number }>(app, 'POST', '/api/buchungen', { art: 'einfach', vorlageId: null, finanzkonto: '1200', steuerschluessel, text, ...rest })).id;
}

/**
 * 2026: Alpha 100 € Umsatz, 10 € Bankgebühr direkt; Beta 300 € Umsatz; allgemein 40 € IHK, 10 € Bankgebühr, 5 € Gewerbesteuer.
 * Gemeinkosten −50 €, Schlüssel 25 % / 75 %, Umlage −12,50 € / −37,50 €, Jahresergebnis 335 €.
 */
export async function szenario(app: FastifyInstance): Promise<{ alpha: number; beta: number }> {
  const alpha = (await json<{ id: number }>(app, 'POST', '/api/projekte', { name: 'Alpha', kuerzel: 'AL', ton: 1, startDatum: '2025-01-01' })).id;
  const beta = (await json<{ id: number }>(app, 'POST', '/api/projekte', { name: 'Beta', kuerzel: 'BE', ton: 2, startDatum: '2026-03-01' })).id;
  await buche(app, { datum: '2026-02-10', gegenkonto: '8400', richtung: 'einnahme', bruttoCent: 11_900, steuerschluessel: 'UST19', projektId: alpha, text: 'Erlös Alpha' });
  await buche(app, { datum: '2026-03-15', gegenkonto: '8400', richtung: 'einnahme', bruttoCent: 35_700, steuerschluessel: 'UST19', projektId: beta, text: 'Erlös Beta' });
  await buche(app, { datum: '2026-02-28', gegenkonto: '4970', richtung: 'ausgabe', bruttoCent: 1_000, projektId: alpha, text: 'Gebühr Alpha' });
  await buche(app, { datum: '2026-04-01', gegenkonto: '4380', richtung: 'ausgabe', bruttoCent: 4_000, text: 'IHK' });
  await buche(app, { datum: '2026-06-30', gegenkonto: '4970', richtung: 'ausgabe', bruttoCent: 1_000, text: 'Kontoführung' });
  await buche(app, { datum: '2026-05-10', gegenkonto: '4320', richtung: 'ausgabe', bruttoCent: 500, text: 'Gewerbesteuer' });
  return { alpha, beta };
}
