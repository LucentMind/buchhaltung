import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { auswertung } from '../src/export/tabellen';
import { testDb } from './helfer';

let app: FastifyInstance;
let db: Db;
beforeEach(async () => {
  db = testDb();
  app = buildApp({ db, jetzt: () => Date.UTC(2026, 0, 15) });
  await app.ready();
  for (const [datum, betrag, konto, richtung] of [
    ['2025-01-10', 2_500_000, '0800', 'einnahme'],
    ['2025-03-01', 11_900, '8400', 'einnahme'],
  ] as const) {
    const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: { art: 'einfach', vorlageId: null, datum, text: `Buchung ${konto}`, richtung, bruttoCent: betrag, finanzkonto: '1200', gegenkonto: konto, steuerschluessel: 'KEIN' } });
    expect(res.statusCode).toBe(201);
  }
});
afterEach(async () => {
  await app.close();
});

describe('Bilanz als Tabelle', () => {
  it('nennt den Stichtag deutsch im Titel', () => {
    const a = auswertung({ db } as never, 'bilanz', 2025);
    expect(a.titel).toBe('Bilanz zum 31.12.2025');
  });

  it('gibt Pseudokonten (Jahresergebnis, Vortrag) ohne Kontonummer aus', () => {
    const a = auswertung({ db } as never, 'bilanz', 2025);
    const namen = a.tabellen.flatMap((t) => t.zeilen.map((z) => String(z.zellen[0])));
    expect(namen).toContain('Jahresüberschuss');
    expect(namen.filter((n) => n.startsWith('----') || n.startsWith('0860/0868'))).toEqual([]);
    // echte Konten behalten die Nummer
    expect(namen.some((n) => /^0800 /.test(n))).toBe(true);
  });

  it('gibt den Vortrag als „Gewinn-/Verlustvortrag“ ohne Sammelnummer aus', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: { art: 'manuell', datum: '2025-01-02', text: 'Vortrag', zeilen: [
      { konto: '1200', seite: 'soll', betragCent: 50_000, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '0860', seite: 'haben', betragCent: 50_000, steuerschluessel: null, erzeugtDurchSteuer: false },
    ] } });
    expect(res.statusCode).toBe(201);
    const a = auswertung({ db } as never, 'bilanz', 2025);
    const namen = a.tabellen.flatMap((t) => t.zeilen.map((z) => String(z.zellen[0])));
    expect(namen).toContain('Gewinn-/Verlustvortrag');
    expect(namen.filter((n) => n.includes('0860/0868'))).toEqual([]);
  });
});
