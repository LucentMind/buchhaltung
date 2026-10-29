import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { leseManifest } from '../src/sicherung/archiv';
import { testDb } from './helfer';
import { buche, dienst, multipart, nachHooks, umgebung, type Umgebung } from './sicherungHelfer';

let u: Umgebung;
beforeEach(async () => { u = await umgebung(); });
afterEach(async () => u.aufraeumen());

const ziel = () => u.app.inject({ method: 'PUT', url: '/api/sicherung/einstellungen', payload: { zielordner: u.zielOrdner } });

describe('API Datensicherung', () => {
  it('liefert Status, setzt den Zielordner und sichert', async () => {
    expect((await u.app.inject({ method: 'GET', url: '/api/sicherung/status' })).json()).toMatchObject({ zielordner: null, wartung: false });
    expect((await u.app.inject({ method: 'PUT', url: '/api/sicherung/einstellungen', payload: { zielordner: 'relativ' } })).statusCode).toBe(400);
    expect((await ziel()).json()).toMatchObject({ zielordner: u.zielOrdner });
    const res = await u.app.inject({ method: 'POST', url: '/api/sicherung', payload: {} });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ datei: 'buchhaltung-2026-10-28T180311.zip', anlass: 'manuell' });
    expect((await u.app.inject({ method: 'GET', url: '/api/sicherung/archive' })).json()).toHaveLength(1);
    expect((await u.app.inject({ method: 'POST', url: '/api/sicherung/archive/x.zip/pruefen', payload: {} })).statusCode).toBe(404);
    expect((await u.app.inject({ method: 'POST', url: '/api/sicherung/pruefung', payload: {} })).json()).toMatchObject({ art: 'voll', befunde: [] });
  });

  it('merkt nur erfolgreiche schreibende Anfragen außerhalb von /api/sicherung', async () => {
    await ziel();
    await u.app.inject({ method: 'POST', url: '/api/sicherung', payload: {} });
    await u.app.inject({ method: 'GET', url: '/api/buchungen?jahr=2026' });
    await u.app.inject({ method: 'POST', url: '/api/buchungen', payload: {} });
    await nachHooks();
    expect(dienst(u).status().letzteAenderung).toBeNull();
    u.uhr.ms += 1000;
    await buche(u.app);
    await nachHooks();
    expect(dienst(u).status().letzteAenderung).toBe(new Date(u.uhr.ms).toISOString());
  });

  it('sichert vor und nach dem Excel-Import mit Ersetzen', async () => {
    await ziel();
    u.uhr.ms += 1000;
    const xls = readFileSync(join(__dirname, 'fixtures', 'archiv-beispiel.xls'));
    const res = await u.app.inject({ method: 'POST', url: '/api/migration/excel?ersetzen=1', ...multipart('archiv-beispiel.xls', xls) });
    expect(res.statusCode).toBe(200);
    await nachHooks();
    await dienst(u).leerlauf();
    expect(readdirSync(join(u.datenOrdner, 'sicherungen'))).toEqual(['vor-import-ersetzen-2026-10-28T180312.zip']);
    const imZiel = readdirSync(u.zielOrdner).sort();
    expect(imZiel).toHaveLength(2);
    const anlaesse = await Promise.all(imZiel.map(async (n) => (await leseManifest(join(u.zielOrdner, n))).anlass));
    expect(anlaesse.sort()).toEqual(['excel_import', 'vor_import_ersetzen']);
  });

  it('beantwortet während der Wartung nur den Status', async () => {
    (dienst(u) as unknown as { wartungAn: boolean }).wartungAn = true;
    const res = await u.app.inject({ method: 'GET', url: '/api/buchungen?jahr=2026' });
    expect(res.statusCode).toBe(503);
    expect(res.json().fehler.code).toBe('WARTUNG');
    expect((await u.app.inject({ method: 'GET', url: '/api/sicherung/status' })).statusCode).toBe(200);
    const schreibend = [
      { method: 'POST' as const, url: '/api/buchungen', payload: {} },
      { method: 'PUT' as const, url: '/api/stammdaten', payload: {} },
      { method: 'POST' as const, url: '/api/sicherung', payload: {} },
      { method: 'PUT' as const, url: '/api/sicherung/einstellungen', payload: { zielordner: u.zielOrdner } },
    ];
    for (const anfrage of schreibend) {
      const r = await u.app.inject(anfrage);
      expect(r.statusCode, `${anfrage.method} ${anfrage.url}`).toBe(503);
      expect(r.json().fehler.code).toBe('WARTUNG');
    }
    expect(dienst(u).status()).toMatchObject({ zielordner: null, letzteSicherung: null });
    (dienst(u) as unknown as { wartungAn: boolean }).wartungAn = false;
  });

  it('stellt aus einem hochgeladenen Archiv wieder her', async () => {
    await ziel();
    const datei = (await u.app.inject({ method: 'POST', url: '/api/sicherung', payload: {} })).json().datei as string;
    u.uhr.ms += 60_000;
    await buche(u.app);
    const vorschau = await u.app.inject({ method: 'POST', url: '/api/sicherung/wiederherstellung', ...multipart(datei, readFileSync(join(u.zielOrdner, datei))) });
    expect(vorschau.statusCode).toBe(200);
    const { id } = vorschau.json() as { id: string };
    const falsch = await u.app.inject({ method: 'POST', url: `/api/sicherung/wiederherstellung/${id}/ausfuehren`, payload: { bestaetigung: 'falsch' } });
    expect(falsch.statusCode).toBe(400);
    const ok = await u.app.inject({ method: 'POST', url: `/api/sicherung/wiederherstellung/${id}/ausfuehren`, payload: { bestaetigung: '28.10.2026' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().wiederherstellungen).toHaveLength(1);
    expect((await u.app.inject({ method: 'DELETE', url: '/api/sicherung/wiederherstellung/0123456789abcdef' })).statusCode).toBe(404);
    expect((await u.app.inject({ method: 'POST', url: '/api/sicherung/wiederherstellung', payload: { archiv: datei } })).statusCode).toBe(200);
  });

  it('meldet ohne Datenordner KEIN_DATENORDNER', async () => {
    const app = buildApp({ db: testDb() });
    await app.ready();
    const res = await app.inject({ method: 'GET', url: '/api/sicherung/status' });
    expect(res.statusCode).toBe(500);
    expect(res.json().fehler.code).toBe('KEIN_DATENORDNER');
    await app.close();
  });
});
