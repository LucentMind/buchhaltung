import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { testDb } from './helfer';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
let app: FastifyInstance;
beforeEach(async () => {
  app = buildApp({ db: testDb(), jetzt: () => Date.UTC(2026, 10, 2, 10) });
  await app.ready();
});
afterEach(async () => app.close());

const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
const put = (url: string, payload: object) => app.inject({ method: 'PUT', url, payload });

function multipart(inhalt: Buffer) {
  const g = '----logo';
  return {
    payload: Buffer.concat([Buffer.from(`--${g}\r\nContent-Disposition: form-data; name="datei"; filename="logo.png"\r\nContent-Type: image/png\r\n\r\n`), inhalt, Buffer.from(`\r\n--${g}--\r\n`)]),
    headers: { 'content-type': `multipart/form-data; boundary=${g}` },
  };
}

describe('Validierung', () => {
  it('meldet Verstöße je Feld auf Deutsch', async () => {
    const r = await post('/api/kunden', { typ: 'unternehmen', name: 'Kundenfirma GmbH', ort: 'x'.repeat(101) });
    expect(r.statusCode).toBe(400);
    expect(r.json().fehler.details.fieldErrors).toEqual({ ort: ['Höchstens 100 Zeichen'] });
  });
});

describe('Kunden', () => {
  it('vergibt K-00001 ff., übernimmt Bestandsnummern, ändert und löscht', async () => {
    const a = await post('/api/kunden', { typ: 'unternehmen', name: 'Kundenfirma GmbH', nummer: 'K-00001' });
    expect(a.statusCode).toBe(201);
    expect(a.json()).toMatchObject({ id: 1, nummer: 'K-00001', format: 'zugferd' });
    const b = await post('/api/kunden', { typ: 'privat', name: 'Erika Muster', format: 'zugferd' });
    expect(b.json()).toMatchObject({ nummer: 'K-00002', format: 'pdf' });
    expect((await post('/api/kunden', { typ: 'unternehmen', name: 'Doppelt', nummer: 'K-00001' })).statusCode).toBe(400);
    const geaendert = await put('/api/kunden/1', { typ: 'unternehmen', name: 'Kundenfirma GmbH', nummer: 'K-00001', email: 'buchhaltung@kundenfirma.de' });
    expect(geaendert.json().email).toBe('buchhaltung@kundenfirma.de');
    expect((await app.inject({ method: 'GET', url: '/api/kunden' })).json()).toHaveLength(2);
    expect((await app.inject({ method: 'DELETE', url: '/api/kunden/2' })).statusCode).toBe(204);
  });
});

describe('Artikel', () => {
  it('legt an und prüft das Erlöskonto', async () => {
    const a = await post('/api/artikel', { name: 'Entwicklung Pauschale', einheit: 'LS', preisCent: 130_000, steuersatz: 19, erloeskonto: '8400' });
    expect(a.statusCode).toBe(201);
    expect(a.json()).toMatchObject({ nummer: 'A-0001', preisBrutto: false });
    expect((await post('/api/artikel', { name: 'X', preisCent: 1, steuersatz: 19, erloeskonto: '9999' })).statusCode).toBe(400);
  });
});

describe('Rechnungseinstellungen', () => {
  it('liest Standardwerte, speichert, setzt die letzte Nummer nur aufwärts', async () => {
    const e = (await app.inject({ method: 'GET', url: '/api/rechnung-einstellungen' })).json();
    expect(e).toMatchObject({ formatRechnung: 'R-{N:5}', zahlungszielTage: 14, logo: false, letzteRechnung: 0 });
    const neu = await put('/api/rechnung-einstellungen', { ...e, iban: 'DE89 3704 0044 0532 0130 00', bank: 'Commerzbank' });
    expect(neu.statusCode).toBe(200);
    expect(neu.json().iban).toBe('DE89370400440532013000');
    expect((await put('/api/rechnung-einstellungen/letzte-nummer', { kreis: 'rechnung', letzte: 11 })).statusCode).toBe(204);
    expect((await put('/api/rechnung-einstellungen/letzte-nummer', { kreis: 'rechnung', letzte: 5 })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/rechnung-einstellungen' })).json().letzteRechnung).toBe(11);
  });

  it('Logo: PNG bis 500 KB', async () => {
    expect((await app.inject({ method: 'PUT', url: '/api/rechnung-einstellungen/logo', ...multipart(PNG) })).statusCode).toBe(204);
    const logo = await app.inject({ method: 'GET', url: '/api/rechnung-einstellungen/logo' });
    expect(logo.headers['content-type']).toBe('image/png');
    expect((await app.inject({ method: 'PUT', url: '/api/rechnung-einstellungen/logo', ...multipart(Buffer.from('kein Bild')) })).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: '/api/rechnung-einstellungen/logo' })).statusCode).toBe(204);
  });
});
