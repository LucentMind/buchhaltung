import type { FastifyInstance } from 'fastify';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { fakeFabrik, type FakeLaufzeit } from './agentFakeLaufzeit';
import { testDb } from './helfer';

let app: FastifyInstance;
let instanzen: FakeLaufzeit[];
beforeEach(async () => {
  const f = fakeFabrik();
  instanzen = f.instanzen;
  app = buildApp({ db: testDb(), datenOrdner: mkdtempSync(join(tmpdir(), 'agent-routen-')), laufzeitFabrik: f.fabrik, jetzt: () => Date.UTC(2026, 9, 28, 10) });
  await app.ready();
});
afterEach(async () => { await app.close(); });

const PDF = Buffer.from('%PDF-1.4 test');
const kontext = { jahr: 2026, seite: '/buchen' };

async function neu(): Promise<number> {
  const r = await app.inject({ method: 'POST', url: '/api/agent/unterhaltungen', payload: {} });
  expect(r.statusCode).toBe(201);
  return r.json().id;
}

/** Liest den SSE-Strom, bis `anzahl` data-Zeilen da sind, und beendet ihn. */
async function sse(url: string, anzahl: number, lastEventId?: string): Promise<Record<string, unknown>[]> {
  const res = await app.inject({ method: 'GET', url, headers: lastEventId ? { 'last-event-id': lastEventId } : {}, payloadAsStream: true });
  expect(res.headers['content-type']).toBe('text/event-stream');
  const stream = res.stream();
  const daten: Record<string, unknown>[] = [];
  let rest = '';
  for await (const chunk of stream) {
    rest += chunk.toString();
    for (const zeile of rest.split('\n')) if (zeile.startsWith('data: ')) daten.push(JSON.parse(zeile.slice(6)));
    rest = rest.slice(rest.lastIndexOf('\n') + 1);
    if (daten.length >= anzahl) break;
  }
  stream.destroy();
  return daten.slice(0, anzahl);
}

describe('Agent-Routen', () => {
  it('status, anlegen, listen, umbenennen, löschen', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/agent/status' })).json()).toMatchObject({ anmeldequelle: 'unbekannt', standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 0 });
    const id = await neu();
    const liste = await app.inject({ method: 'GET', url: '/api/agent/unterhaltungen' });
    expect(liste.json()).toHaveLength(1);
    const p = await app.inject({ method: 'PATCH', url: `/api/agent/unterhaltungen/${id}`, payload: { titel: 'Test', modell: 'claude-sonnet-5-5' } });
    expect(p.json()).toMatchObject({ titel: 'Test', modell: 'claude-sonnet-5-5' });
    expect((await app.inject({ method: 'PATCH', url: `/api/agent/unterhaltungen/${id}`, payload: { modell: 'gpt-9' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: `/api/agent/unterhaltungen/${id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/api/agent/unterhaltungen/${id}` })).statusCode).toBe(404);
  });

  it('Nachricht senden startet die Laufzeit; der Stream liefert nummerierte Ereignisse und spielt ab Last-Event-ID nach', async () => {
    const id = await neu();
    const s = await app.inject({ method: 'POST', url: `/api/agent/unterhaltungen/${id}/nachrichten`, payload: { text: 'Hallo', anhangIds: [], kontext } });
    expect(s.statusCode).toBe(202);
    expect(instanzen[0]!.gesendet[0]?.text).toBe('Hallo');
    instanzen[0]!.melde({ art: 'status', status: 'denkt' });
    instanzen[0]!.melde({ art: 'nachricht', nachrichtId: 'n1', text: 'Hallo zurück' });
    const alle = await sse(`/api/agent/unterhaltungen/${id}/stream`, 2);
    expect(alle.map((e) => e['nr'])).toEqual([1, 2]);
    expect(alle[1]).toMatchObject({ art: 'nachricht', text: 'Hallo zurück', unterhaltungId: id });
    const ab = await sse(`/api/agent/unterhaltungen/${id}/stream`, 1, '1');
    expect(ab[0]).toMatchObject({ nr: 2 });
    const abQuery = await sse(`/api/agent/unterhaltungen/${id}/stream?ab=1`, 1);
    expect(abQuery[0]).toMatchObject({ nr: 2 });
    const detail = await app.inject({ method: 'GET', url: `/api/agent/unterhaltungen/${id}` });
    expect(detail.json().nachrichten.map((n: { art: string }) => n.art)).toEqual(['nutzer', 'assistent']);
  });

  it('Freigabe beantworten, verfallen → 409, unterbrechen', async () => {
    const id = await neu();
    await app.inject({ method: 'POST', url: `/api/agent/unterhaltungen/${id}/nachrichten`, payload: { text: 'x', anhangIds: [], kontext } });
    instanzen[0]!.offene = [{ anfrageId: 'a1', toolUseId: 't', tool: 'konto_anlegen', stufe: 'normal', eingabe: {}, vorschau: null }];
    expect((await app.inject({ method: 'POST', url: `/api/agent/unterhaltungen/${id}/freigaben/a1`, payload: { entscheidung: 'freigeben' } })).statusCode).toBe(204);
    const r = await app.inject({ method: 'POST', url: `/api/agent/unterhaltungen/${id}/freigaben/a1`, payload: { entscheidung: 'freigeben' } });
    expect(r.statusCode).toBe(409);
    expect(r.json().fehler.code).toBe('FREIGABE_VERFALLEN');
    expect((await app.inject({ method: 'POST', url: `/api/agent/unterhaltungen/${id}/freigaben/a1`, payload: { entscheidung: 'vielleicht' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: `/api/agent/unterhaltungen/${id}/unterbrechen` })).statusCode).toBe(204);
    expect(instanzen[0]!.unterbrochen).toBe(1);
  });

  it('Anhang hochladen (Multipart), Grenzen, Einstellungen, Aufräumen', async () => {
    const id = await neu();
    const grenze = `----grenze${Date.now()}`;
    const body = Buffer.concat([
      Buffer.from(`--${grenze}\r\nContent-Disposition: form-data; name="datei"; filename="rechnung.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
      PDF,
      Buffer.from(`\r\n--${grenze}--\r\n`),
    ]);
    const up = await app.inject({ method: 'POST', url: `/api/agent/unterhaltungen/${id}/anhaenge`, headers: { 'content-type': `multipart/form-data; boundary=${grenze}` }, payload: body });
    expect(up.statusCode).toBe(201);
    expect(up.json()).toMatchObject({ dateiname: 'rechnung.pdf', mime: 'application/pdf' });
    const e = await app.inject({ method: 'PUT', url: '/api/agent/einstellungen', payload: { modell: 'claude-sonnet-5-5', budgetUsd: 10 } });
    expect(e.json()).toEqual({ modell: 'claude-sonnet-5-5', budgetUsd: 10 });
    expect((await app.inject({ method: 'GET', url: '/api/agent/einstellungen' })).json()).toEqual({ modell: 'claude-sonnet-5-5', budgetUsd: 10 });
    const auf = await app.inject({ method: 'POST', url: '/api/agent/aufraeumen', payload: { aelterAlsTage: 90 } });
    expect(auf.json()).toEqual({ geloescht: 0 });
    expect((await app.inject({ method: 'GET', url: '/api/agent/status' })).json()).toMatchObject({ standardModell: 'claude-sonnet-5-5', budgetUsd: 10, arbeitsordnerBytes: PDF.length, unterhaltungen: 1 });
  });

  it('Cross-Site-Anfragen werden auch auf den Agent-Routen abgelehnt', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/agent/unterhaltungen', payload: {}, headers: { origin: 'https://boese.example' } });
    expect(r.statusCode).toBe(403);
  });

  it('Fremder Host wird auch beim Stream abgelehnt; Schließen der App beendet die Laufzeiten', async () => {
    const id = await neu();
    const r = await app.inject({ method: 'GET', url: `/api/agent/unterhaltungen/${id}/stream`, headers: { host: 'boese.example' } });
    expect(r.statusCode).toBe(403);
    await app.inject({ method: 'POST', url: `/api/agent/unterhaltungen/${id}/nachrichten`, payload: { text: 'x', anhangIds: [], kontext } });
    await app.close();
    expect(instanzen[0]!.beendet).toBe(true);
    app = buildApp({ db: testDb() }); // für das afterEach
    await app.ready();
  });

  it('Ein offener Stream blockiert das Herunterfahren nicht', async () => {
    const id = await neu();
    await app.listen({ host: '127.0.0.1', port: 0 });
    const port = (app.server.address() as { port: number }).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/agent/unterhaltungen/${id}/stream`);
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    const leser = res.body!.getReader();
    expect(new TextDecoder().decode((await leser.read()).value)).toContain(': verbunden');
    await app.close();
    expect((await leser.read()).done).toBe(true);
    app = buildApp({ db: testDb() }); // für das afterEach
    await app.ready();
  });
});
