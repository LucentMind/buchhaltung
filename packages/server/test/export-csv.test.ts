import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { csvAusAuswertung, datumDe, euroCsv } from '../src/export/csv';
import { testDb } from './helfer';

let app: FastifyInstance;
let db: Db;
beforeEach(async () => {
  db = testDb();
  app = buildApp({ db, jetzt: () => Date.UTC(2026, 0, 15) });
  await app.ready();
  for (const [datum, betrag, konto, richtung, schluessel] of [
    ['2025-01-10', 2_500_000, '0800', 'einnahme', 'KEIN'],
    ['2025-02-01', 3_490, '4970', 'ausgabe', 'KEIN'],
    ['2025-03-01', 11_900, '8400', 'einnahme', 'UST19'],
  ] as const) {
    const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: { art: 'einfach', vorlageId: null, datum, text: `Buchung ${konto}`, richtung, bruttoCent: betrag, finanzkonto: '1200', gegenkonto: konto, steuerschluessel: schluessel } });
    expect(res.statusCode).toBe(201);
  }
});
afterEach(async () => {
  await app.close();
});

const csv = async (pfad: string) => {
  const res = await app.inject({ method: 'GET', url: pfad });
  return { res, text: res.rawPayload.toString('utf8') };
};

describe('CSV-Hilfen', () => {
  it('formatiert Beträge und Daten deutsch', () => {
    expect(euroCsv(123_456)).toBe('1234,56');
    expect(euroCsv(-5)).toBe('-0,05');
    expect(euroCsv(0)).toBe('0,00');
    expect(datumDe('2025-03-01')).toBe('01.03.2025');
  });

  it('maskiert Semikolon und Anführungszeichen', () => {
    const b = csvAusAuswertung({ titel: 'T', jahr: 2025, dateiname: 't', querformat: false, tabellen: [{ titel: 'T', spalten: [{ titel: 'A', art: 'text' }], zeilen: [{ zellen: ['a;b "c"'] }] }] });
    expect(b.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
    expect(b.toString('utf8').slice(1)).toBe('A\r\n"a;b ""c"""\r\n');
  });
});

describe('GET /api/exporte/auswertung/:art/csv', () => {
  it('Journal mit einer Zeile je Buchungszeile', async () => {
    const { res, text } = await csv('/api/exporte/auswertung/journal/csv?jahr=2025');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe('attachment; filename="journal-2025.csv"');
    const zeilen = text.slice(1).trimEnd().split('\r\n');
    expect(zeilen[0]).toBe('Datum;Beleg;Text;Konto;Bezeichnung;Soll;Haben');
    expect(zeilen).toHaveLength(1 + 2 + 2 + 3);
    expect(zeilen).toContain('01.02.2025;2025-02-001;Buchung 4970;4970;Nebenkosten des Geldverkehrs;34,90;');
  });

  it('Saldenliste mit Summenzeile', async () => {
    const { text } = await csv('/api/exporte/auswertung/saldenliste/csv?jahr=2025');
    const zeilen = text.slice(1).trimEnd().split('\r\n');
    expect(zeilen[0]).toBe('Konto;Bezeichnung;Typ;EB;Soll;Haben;Saldo');
    expect(zeilen.at(-1)).toMatch(/^Summe;;;0,00;/);
  });

  it('Kontenblatt braucht ein Konto', async () => {
    expect((await csv('/api/exporte/auswertung/kontenblatt/csv?jahr=2025')).res.statusCode).toBe(400);
    const { res, text } = await csv('/api/exporte/auswertung/kontenblatt/csv?jahr=2025&konto=1200');
    expect(res.headers['content-disposition']).toBe('attachment; filename="kontenblatt-2025-1200.csv"');
    expect(text).toMatch(/Eröffnungssaldo/);
    expect(text).toMatch(/Schlusssaldo;;;25084,10\r\n$/);
  });

  it('Bilanz mit Abschnittsspalte für Aktiva und Passiva', async () => {
    const { text } = await csv('/api/exporte/auswertung/bilanz/csv?jahr=2025');
    const zeilen = text.slice(1).trimEnd().split('\r\n');
    expect(zeilen[0]).toBe('Abschnitt;Posten/Konto;Betrag');
    expect(zeilen.some((z) => z.startsWith('Aktiva;B. Umlaufvermögen;25084,10'))).toBe(true);
    expect(zeilen.some((z) => z.startsWith('Passiva;A. Eigenkapital;'))).toBe(true);
  });

  it('GuV, Anlagenspiegel und Protokoll liefern CSV', async () => {
    for (const art of ['guv', 'anlagenspiegel', 'protokoll']) {
      const { res } = await csv(`/api/exporte/auswertung/${art}/csv?jahr=2025`);
      expect(res.statusCode).toBe(200);
    }
  });

  it('lehnt unbekannte Art und Format ab', async () => {
    expect((await csv('/api/exporte/auswertung/foo/csv?jahr=2025')).res.statusCode).toBe(400);
    expect((await csv('/api/exporte/auswertung/journal/xls?jahr=2025')).res.statusCode).toBe(400);
  });
});
