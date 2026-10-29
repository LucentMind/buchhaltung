import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pruefungen } from '../src/dienste/pruefungen';
import { entwurf, rechnungsApp, type RechnungsKontext } from './rechnungHelfer';

let ctx: RechnungsKontext;
beforeEach(async () => { ctx = await rechnungsApp(Date.UTC(2026, 11, 1, 10)); });
afterEach(async () => ctx.aufraeumen());

const post = (url: string, payload: object = {}) => ctx.app.inject({ method: 'POST', url, payload });
const get = async (url: string) => (await ctx.app.inject({ method: 'GET', url })).json();

describe('Offene Posten', () => {
  it('Liste, Stichtag, überfällig, Guthaben', async () => {
    const a = (await post(`/api/rechnungen/${(await entwurf(ctx.app)).id}/festschreiben`)).json();
    const b = (await post(`/api/rechnungen/${(await entwurf(ctx.app, { rechnungsdatum: '2026-11-25' })).id}/festschreiben`)).json();
    await post(`/api/rechnungen/${b.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-28', betragCent: 155_700 });
    const heute = await get('/api/offene-posten');
    expect(heute.map((p: { nummer: string | null; offenCent: number; ueberfaelligTage: number; art: string }) => [p.nummer, p.offenCent, p.ueberfaelligTage, p.art])).toEqual([
      ['R-00012', 154_700, 15, 'rechnung'],
      [null, -1_000, 0, 'guthaben'],
    ]);
    expect(await get('/api/offene-posten?ueberfaellig=1')).toHaveLength(1);
    const stichtag = await get('/api/offene-posten?stichtag=2026-11-26');
    expect(stichtag.map((p: { nummer: string }) => p.nummer)).toEqual(['R-00012', 'R-00013']);
    const csv = await ctx.app.inject({ method: 'GET', url: '/api/offene-posten.csv?stichtag=2026-11-26' });
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body.startsWith('﻿')).toBe(true);
    expect(csv.body.slice(1).split('\r\n')[0]).toBe('Nummer;Kunde;Datum;Fällig am;Betrag;Offen;Tage überfällig;Mahnstufe');
    expect(csv.body).toContain('R-00012;Kundenfirma GmbH;02.11.2026;16.11.2026;1547,00;1547,00;10;0');
    expect(a.nummer).toBe('R-00012');
  });

  it('Dashboard zählt überfällige Rechnungen', async () => {
    await post(`/api/rechnungen/${(await entwurf(ctx.app)).id}/festschreiben`);
    expect((await get('/api/dashboard?jahr=2026')).ueberfaelligeRechnungen).toEqual({ anzahl: 1, summeCent: 154_700 });
  });
});

describe('Prüfungen zum Abschluss', () => {
  it('ohne Abweichung keine Befunde; Entwurf im Jahr als Hinweis', async () => {
    await post(`/api/rechnungen/${(await entwurf(ctx.app)).id}/festschreiben`);
    await entwurf(ctx.app);
    const codes = pruefungen(ctx.db, 2026).map((p) => p.code);
    expect(codes).not.toContain('OFFENE_POSTEN_ABWEICHUNG');
    expect(codes).not.toContain('UST_NICHT_FAELLIG_ABWEICHUNG');
    expect(codes).toContain('RECHNUNG_ENTWURF');
  });

  it('Buchung auf 1400 ohne Rechnung ergibt eine Abweichung', async () => {
    await post('/api/buchungen', { art: 'manuell', datum: '2026-11-03', text: 'von Hand', zeilen: [{ konto: '1400', seite: 'soll', betragCent: 1000 }, { konto: '8400', seite: 'haben', betragCent: 1000 }] });
    expect(pruefungen(ctx.db, 2026).map((p) => p.code)).toContain('OFFENE_POSTEN_ABWEICHUNG');
  });
});
