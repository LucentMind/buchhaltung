import type { RechnungDetail, RechnungEntwurf } from '@buchhaltung/shared';
import type { FastifyInstance } from 'fastify';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { leseStammdaten, schreibeStammdaten } from '../src/dienste/stammdaten';
import { setzeMusterStammdaten, testDb } from './helfer';

export interface RechnungsKontext { app: FastifyInstance; db: Db; ordner: string; aufraeumen: () => Promise<void> }

/** App mit Datenordner, vollständigen Stammdaten, Bankverbindung, Kunde K-00001 und letzter Nummer 11. */
export async function rechnungsApp(jetzt = Date.UTC(2026, 10, 2, 10)): Promise<RechnungsKontext> {
  const db = testDb();
  setzeMusterStammdaten(db);
  schreibeStammdaten(db, { ...leseStammdaten(db), registergericht: 'Amtsgericht München', handelsregisternummer: 'HRB 123456', geschaeftsfuehrer: 'Max Muster' }, '2026-01-01');
  const ordner = mkdtempSync(join(tmpdir(), 'rechnung-'));
  const app = buildApp({ db, datenOrdner: ordner, jetzt: () => jetzt });
  await app.ready();
  const e = (await app.inject({ method: 'GET', url: '/api/rechnung-einstellungen' })).json();
  const res = await app.inject({ method: 'PUT', url: '/api/rechnung-einstellungen', payload: { ...e, iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', bank: 'Commerzbank', kontaktName: 'Max Muster', telefon: '089 123456', email: 'rechnung@muster.de' } });
  expect(res.statusCode).toBe(200);
  expect((await app.inject({ method: 'PUT', url: '/api/rechnung-einstellungen/letzte-nummer', payload: { kreis: 'rechnung', letzte: 11 } })).statusCode).toBe(204);
  const k = await app.inject({ method: 'POST', url: '/api/kunden', payload: { typ: 'unternehmen', nummer: 'K-00001', name: 'Kundenfirma GmbH', strasse: 'Kundenweg', hausnummer: '7', plz: '10115', ort: 'Berlin', email: 'buchhaltung@kundenfirma.de', ustId: 'DE123456789' } });
  expect(k.statusCode).toBe(201);
  return { app, db, ordner, aufraeumen: async () => { await app.close(); rmSync(ordner, { recursive: true, force: true }); } };
}

export async function entwurf(app: FastifyInstance, x: Partial<RechnungEntwurf> = {}): Promise<RechnungDetail> {
  const res = await app.inject({
    method: 'POST', url: '/api/rechnungen',
    payload: {
      kundeId: 1, betreff: 'Projekt Android Software Development', rechnungsdatum: '2026-11-02', leistungVon: '2026-10-01', leistungBis: '2026-10-31', preisart: 'netto',
      positionen: [{ text: 'Android/AI Software Development Oktober', mengeMilli: 1000, einheit: 'C62', preisCent: 130_000, steuersatz: 19, erloeskonto: '8400' }],
      ...x,
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}
