import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { entwurf, rechnungsApp, type RechnungsKontext } from './rechnungHelfer';

let ctx: RechnungsKontext;
beforeEach(async () => { ctx = await rechnungsApp(); });
afterEach(async () => ctx.aufraeumen());

describe('Entwürfe', () => {
  it('legt an, übernimmt das Format des Kunden, rechnet auf dem Server', async () => {
    const r = await entwurf(ctx.app);
    expect(r).toMatchObject({ status: 'entwurf', zahlstatus: 'entwurf', nummer: null, format: 'zugferd', nettoCent: 130_000, steuerCent: 24_700, bruttoCent: 154_700, offenCent: 0 });
    expect(r.positionen[0]).toMatchObject({ pos: 1, nettoCent: 130_000 });
  });

  it('berechnen liefert Befunde und die nächste Nummer', async () => {
    const r = await entwurf(ctx.app, { positionen: [] });
    const b = (await ctx.app.inject({ method: 'POST', url: `/api/rechnungen/${r.id}/berechnen` })).json();
    expect(b.naechsteNummer).toBe('R-00012');
    expect(b.befunde.map((x: { feld: string }) => x.feld)).toEqual(['positionen']);
  });

  it('ersetzt und löscht Entwürfe', async () => {
    const r = await entwurf(ctx.app);
    const neu = await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${r.id}`, payload: { kundeId: 1, rechnungsdatum: '2026-11-03', leistungVon: '2026-10-01', preisart: 'brutto', positionen: [{ text: 'Buch', mengeMilli: 2000, einheit: 'H87', preisCent: 1070, steuersatz: 7, erloeskonto: '8300' }] } });
    expect(neu.statusCode).toBe(200);
    expect(neu.json()).toMatchObject({ preisart: 'brutto', nettoCent: 2000, steuerCent: 140, bruttoCent: 2140 });
    expect((await ctx.app.inject({ method: 'DELETE', url: `/api/rechnungen/${r.id}` })).statusCode).toBe(204);
    expect((await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${r.id}` })).statusCode).toBe(404);
  });

  it('lehnt unbekannte Kunden und unbekannte Erlöskonten ab, Privatkunde bekommt PDF', async () => {
    const base = { rechnungsdatum: '2026-11-02', leistungVon: '2026-10-01', preisart: 'netto', positionen: [] };
    expect((await ctx.app.inject({ method: 'POST', url: '/api/rechnungen', payload: { ...base, kundeId: 99 } })).statusCode).toBe(404);
    const pos = [{ text: 'X', mengeMilli: 1000, preisCent: 100, steuersatz: 19, erloeskonto: '9999' }];
    expect((await ctx.app.inject({ method: 'POST', url: '/api/rechnungen', payload: { ...base, kundeId: 1, positionen: pos } })).statusCode).toBe(400);
    await ctx.app.inject({ method: 'POST', url: '/api/kunden', payload: { typ: 'privat', name: 'Erika Muster' } });
    expect((await entwurf(ctx.app, { kundeId: 2, format: 'xrechnung' })).format).toBe('pdf');
  });

  it('Liste filtert nach Status', async () => {
    await entwurf(ctx.app);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/rechnungen?status=entwurf' })).json()).toHaveLength(1);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/rechnungen?status=offen' })).json()).toHaveLength(0);
  });

  it('Buchungsbezug für das Journal', async () => {
    const r = await entwurf(ctx.app);
    const f = (await ctx.app.inject({ method: 'POST', url: `/api/rechnungen/${r.id}/festschreiben` })).json();
    expect((await ctx.app.inject({ method: 'GET', url: '/api/rechnungen/buchungsbezug?jahr=2026' })).json()).toEqual([{ buchungId: f.buchungId, rechnungId: f.id, nummer: 'R-00012' }]);
  });

  it('Buchungsbezug enthält auch Zahlungsbuchungen und filtert nach Jahr', async () => {
    const r = await entwurf(ctx.app);
    const f = (await ctx.app.inject({ method: 'POST', url: `/api/rechnungen/${r.id}/festschreiben` })).json();
    await ctx.app.inject({ method: 'POST', url: `/api/rechnungen/${f.id}/zahlungen`, payload: { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: f.bruttoCent } });
    const bezug = (await ctx.app.inject({ method: 'GET', url: '/api/rechnungen/buchungsbezug?jahr=2026' })).json();
    expect(bezug).toHaveLength(2);
    expect(bezug.every((x: { rechnungId: number; nummer: string }) => x.rechnungId === f.id && x.nummer === 'R-00012')).toBe(true);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/rechnungen/buchungsbezug?jahr=2025' })).json()).toEqual([]);
  });
});
