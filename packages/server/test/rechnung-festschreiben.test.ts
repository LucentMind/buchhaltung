import { createHash } from 'node:crypto';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { entwurf, rechnungsApp, type RechnungsKontext } from './rechnungHelfer';

let ctx: RechnungsKontext;
beforeEach(async () => { ctx = await rechnungsApp(); });
afterEach(async () => ctx.aufraeumen());

const festschreiben = (id: number) => ctx.app.inject({ method: 'POST', url: `/api/rechnungen/${id}/festschreiben` });

describe('Festschreiben', () => {
  it('vergibt R-00012, bucht die Forderung (Ist), hängt die ZUGFeRD-Datei an', async () => {
    const r = await entwurf(ctx.app);
    const res = await festschreiben(r.id);
    expect(res.statusCode, res.body).toBe(200);
    const f = res.json();
    expect(f).toMatchObject({ nummer: 'R-00012', status: 'festgeschrieben', zahlstatus: 'offen', offenCent: 154_700, faelligAm: '2026-11-16', versteuerung: 'ist' });
    const b = (await ctx.app.inject({ method: 'GET', url: `/api/buchungen/${f.buchungId}` })).json();
    expect(b).toMatchObject({ datum: '2026-11-02', belegnummer: 'R-00012', text: 'Kundenfirma GmbH · R-00012' });
    expect(b.zeilen.map((z: { konto: string; seite: string; betragCent: number }) => [z.konto, z.seite, z.betragCent])).toEqual([
      ['1400', 'soll', 154_700], ['8400', 'haben', 130_000], ['1766', 'haben', 24_700],
    ]);
    expect(b.belege).toHaveLength(1);
    expect(b.belege[0]).toMatchObject({ mime: 'application/pdf', dateiname: 'Rechnung_R-00012_Kundenfirma_GmbH_2026-11-02.pdf' });
    const datei = await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${f.id}/datei` });
    expect(datei.statusCode).toBe(200);
    expect(datei.rawPayload.toString('latin1')).toContain('factur-x.xml');
    expect(createHash('sha256').update(datei.rawPayload).digest('hex')).toBe(f.dateiSha256);
    expect((await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${f.id}`, payload: {} })).statusCode).toBe(400);
  });

  it('Pflichtangaben fehlen: 400 mit Befunden, nichts vergeben', async () => {
    const r = await entwurf(ctx.app, { positionen: [] });
    const res = await festschreiben(r.id);
    expect(res.statusCode).toBe(400);
    expect(res.json().fehler.details.befunde.map((b: { feld: string }) => b.feld)).toEqual(['positionen']);
    const n = await ctx.app.inject({ method: 'POST', url: `/api/rechnungen/${r.id}/berechnen` });
    expect(n.json().naechsteNummer).toBe('R-00012');
  });

  it('gleichzeitiges Festschreiben vergibt lückenlos', async () => {
    const a = await entwurf(ctx.app);
    const b = await entwurf(ctx.app);
    const [x, y] = await Promise.all([festschreiben(a.id), festschreiben(b.id)]);
    expect([x.json().nummer, y.json().nummer].sort()).toEqual(['R-00012', 'R-00013']);
  });

  it('XRechnung: XML als Rechnung, PDF als Sichtkopie', async () => {
    await ctx.app.inject({ method: 'PUT', url: '/api/kunden/1', payload: { typ: 'unternehmen', nummer: 'K-00001', name: 'Kundenfirma GmbH', strasse: 'Kundenweg', hausnummer: '7', plz: '10115', ort: 'Berlin', email: 'buchhaltung@kundenfirma.de', format: 'xrechnung', kaeuferreferenz: '04011000-12345-67' } });
    const r = await entwurf(ctx.app);
    const f = (await festschreiben(r.id)).json();
    const b = (await ctx.app.inject({ method: 'GET', url: `/api/buchungen/${f.buchungId}` })).json();
    expect(b.belege.map((x: { mime: string }) => x.mime).sort()).toEqual(['application/pdf', 'application/xml']);
    const xml = await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${f.id}/datei` });
    expect(xml.headers['content-type']).toContain('application/xml');
    expect((await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${f.id}/sichtkopie` })).headers['content-type']).toBe('application/pdf');
  });

  it('Journal sperrt die Buchung, Beleg lässt sich nicht entfernen, veränderte Datei wird nicht ausgeliefert', async () => {
    const f = (await festschreiben((await entwurf(ctx.app)).id)).json();
    expect((await ctx.app.inject({ method: 'DELETE', url: `/api/buchungen/${f.buchungId}` })).statusCode).toBe(409);
    expect((await ctx.app.inject({ method: 'POST', url: `/api/buchungen/${f.buchungId}/storno`, payload: {} })).statusCode).toBe(409);
    expect((await ctx.app.inject({ method: 'DELETE', url: `/api/buchungen/${f.buchungId}/belege/${f.dateiSha256}` })).statusCode).toBe(409);
    const datei = readdirSync(join(ctx.ordner, 'belege')).find((n) => n.startsWith(f.dateiSha256))!;
    writeFileSync(join(ctx.ordner, 'belege', datei), '%PDF-verändert');
    expect((await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${f.id}/datei` })).statusCode).toBe(409);
  });

  it('Soll-Versteuerung bucht UST19 auf 1776', async () => {
    const st = (await ctx.app.inject({ method: 'GET', url: '/api/stammdaten' })).json();
    expect((await ctx.app.inject({ method: 'PUT', url: '/api/stammdaten', payload: { ...st, versteuerung: 'soll' } })).statusCode).toBe(200);
    const f = (await festschreiben((await entwurf(ctx.app)).id)).json();
    const b = (await ctx.app.inject({ method: 'GET', url: `/api/buchungen/${f.buchungId}` })).json();
    expect(b.zeilen.map((z: { konto: string; steuerschluessel: string | null }) => [z.konto, z.steuerschluessel])).toEqual([['1400', null], ['8400', 'UST19'], ['1776', null]]);
  });

  it('Entwurf während der Dateierzeugung geändert: 409, bleibt Entwurf, Nummer nicht vergeben', async () => {
    const r = await entwurf(ctx.app);
    const dienst = ctx.app.dienste.rechnungen as unknown as { erzeugeDateien: (d: unknown) => Promise<unknown> };
    const original = dienst.erzeugeDateien.bind(dienst);
    vi.spyOn(dienst, 'erzeugeDateien').mockImplementation(async (d) => {
      const dateien = await original(d);
      const put = await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${r.id}`, payload: { ...r, betreff: 'Geändert während des Festschreibens', positionen: r.positionen.map((p) => ({ ...p, preisCent: 200_000 })) } });
      expect(put.statusCode, put.body).toBe(200);
      return dateien;
    });
    const res = await festschreiben(r.id);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().fehler.nachricht).toContain('während des Festschreibens geändert');
    vi.restoreAllMocks();
    const danach = (await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${r.id}` })).json();
    expect(danach).toMatchObject({ status: 'entwurf', nummer: null, betreff: 'Geändert während des Festschreibens' });
    const n = await ctx.app.inject({ method: 'POST', url: `/api/rechnungen/${r.id}/berechnen` });
    expect(n.json().naechsteNummer).toBe('R-00012');
  });
});
