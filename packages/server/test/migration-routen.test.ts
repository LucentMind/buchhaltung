import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { testDb } from './helfer';

let app: FastifyInstance;
let ordner: string;
beforeEach(async () => {
  ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-'));
  app = buildApp({ db: testDb(), datenOrdner: ordner });
  await app.ready();
});
afterEach(async () => {
  await app.close();
  fs.rmSync(ordner, { recursive: true, force: true });
});

function multipart(feld: string, dateiname: string, inhalt: Buffer) {
  const grenze = '----bhtest' + Date.now().toString(16);
  const kopf = Buffer.from(
    `--${grenze}\r\nContent-Disposition: form-data; name="${feld}"; filename="${dateiname}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
  );
  const fuss = Buffer.from(`\r\n--${grenze}--\r\n`);
  return { payload: Buffer.concat([kopf, inhalt, fuss]), headers: { 'content-type': `multipart/form-data; boundary=${grenze}` } };
}

async function importiere() {
  const xls = fs.readFileSync(path.join(__dirname, 'fixtures', 'archiv-beispiel.xls'));
  const { payload, headers } = multipart('datei', 'archiv-beispiel.xls', xls);
  return app.inject({ method: 'POST', url: '/api/migration/excel?ersetzen=1', payload, headers });
}

describe('API Migration', () => {
  it('importiert das Excel-Archiv und schreibt den Bericht', async () => {
    const res = await importiere();
    expect(res.statusCode).toBe(200);
    expect(res.json().buchungenJeJahr['2023']).toBe(3);
    expect(fs.existsSync(path.join(ordner, 'exports', 'import-bericht.md'))).toBe(true);
  });

  it('räumt nach dem Neuimport Belegdateien ohne Buchung auf', async () => {
    const belegOrdner = path.join(ordner, 'belege');
    fs.mkdirSync(belegOrdner, { recursive: true });
    const verwaist = path.join(belegOrdner, `${'a'.repeat(64)}.pdf`);
    fs.writeFileSync(verwaist, '%PDF-1.4');
    expect((await importiere()).statusCode).toBe(200);
    expect(fs.existsSync(verwaist)).toBe(false);
  });

  it('liefert den Anpassungsvorschlag mit Gegenzeile 0868', async () => {
    expect((await importiere()).statusCode).toBe(200);
    const res = await app.inject({ method: 'GET', url: '/api/migration/anpassungsvorschlag' });
    expect(res.statusCode).toBe(200);
    const vorschlag = res.json();
    expect(vorschlag.gegenkonto).toBe('0868');
    expect(vorschlag.zeilen.find((z: { konto: string }) => z.konto === '0868')).toMatchObject({ seite: 'soll', betragCent: 3_100 });
  });

  it('bucht die Anpassung genau einmal', async () => {
    expect((await importiere()).statusCode).toBe(200);
    const erste = await app.inject({ method: 'POST', url: '/api/migration/anpassung', payload: {} });
    expect(erste.statusCode).toBe(201);
    expect(erste.json().abschlussSchritt).toBe('anpassung');
    const zweite = await app.inject({ method: 'POST', url: '/api/migration/anpassung', payload: {} });
    expect(zweite.statusCode).toBe(400);
  });
});
