import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { entwurf, rechnungsApp, type RechnungsKontext } from './rechnungHelfer';

let ctx: RechnungsKontext;
beforeEach(async () => { ctx = await rechnungsApp(); });
afterEach(async () => ctx.aufraeumen());

const post = (url: string, payload: object = {}) => ctx.app.inject({ method: 'POST', url, payload });
const get = async (url: string) => (await ctx.app.inject({ method: 'GET', url })).json();
const feste = async (preisCent = 130_000) => (await post(`/api/rechnungen/${(await entwurf(ctx.app, { positionen: [{ text: 'X', mengeMilli: 1000, einheit: 'C62', preisCent, steuersatz: 19, befreiungsgrund: '', erloeskonto: '8400', artikelId: null }] })).id}/festschreiben`)).json();
const zeilen = (b: { zeilen: { konto: string; seite: string; betragCent: number }[] }) => b.zeilen.map((z) => [z.konto, z.seite, z.betragCent]);

describe('Zahlung erfassen', () => {
  it('voll, Ist: 1200 an 1400 und 1766 an 1776 in einer Buchung', async () => {
    const r = await feste();
    const res = await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 154_700 });
    expect(res.statusCode, res.body).toBe(201);
    const d = await get(`/api/rechnungen/${r.id}`);
    expect(d).toMatchObject({ offenCent: 0, zahlstatus: 'bezahlt' });
    expect(d.zuordnungen[0]).toMatchObject({ art: 'zahlung', betragCent: 154_700, anteile: [{ satz: 19, nettoCent: 130_000, steuerCent: 24_700 }] });
    expect(zeilen(await get(`/api/buchungen/${d.zuordnungen[0].buchungId}`))).toEqual([['1200', 'soll', 154_700], ['1766', 'soll', 24_700], ['1400', 'haben', 154_700], ['1776', 'haben', 24_700]]);
  });

  it('Teilzahlung und Überzahlung mit Guthaben, Guthaben verrechnen', async () => {
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 50_000 });
    expect(await get(`/api/rechnungen/${r.id}`)).toMatchObject({ offenCent: 104_700, zahlstatus: 'teilbezahlt' });
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-12', betragCent: 105_700 });
    expect(await get(`/api/rechnungen/${r.id}`)).toMatchObject({ offenCent: 0 });
    expect(await get('/api/kunden/1/guthaben')).toEqual({ guthabenCent: 1_000 });
    const r2 = await feste(10_000);
    expect((await post('/api/kunden/1/guthaben/verrechnen', { rechnungId: r2.id, betragCent: 1_000, datum: '2026-11-13' })).statusCode).toBe(204);
    expect(await get(`/api/rechnungen/${r2.id}`)).toMatchObject({ offenCent: 10_900 });
    expect(await get('/api/kunden/1/guthaben')).toEqual({ guthabenCent: 0 });
    expect((await post('/api/kunden/1/guthaben/verrechnen', { rechnungId: r2.id, betragCent: 1, datum: '2026-11-13' })).statusCode).toBe(400);
  });
});

describe('Zuordnung lösen', () => {
  it('eigene Zahlung wird storniert, Rechnung wieder offen', async () => {
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 154_700 });
    const z = (await get(`/api/rechnungen/${r.id}`)).zuordnungen[0];
    expect((await post(`/api/zuordnungen/${z.id}/loesen`, { datum: '2026-11-11' })).statusCode).toBe(204);
    const d = await get(`/api/rechnungen/${r.id}`);
    expect(d).toMatchObject({ offenCent: 154_700, zahlstatus: 'offen' });
    expect(d.zuordnungen.map((x: { art: string; betragCent: number }) => [x.art, x.betragCent])).toEqual([['zahlung', 154_700], ['zahlung_storno', -154_700]]);
  });

  it('vorhandene Buchung zuordnen (mit Ist-Umbuchung) und wieder freigeben', async () => {
    const r = await feste();
    const b = await post('/api/buchungen', { art: 'manuell', datum: '2026-11-10', text: 'Kundenfirma Zahlung', zeilen: [{ konto: '1200', seite: 'soll', betragCent: 154_700 }, { konto: '1400', seite: 'haben', betragCent: 154_700 }] });
    expect(b.statusCode).toBe(201);
    expect((await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'zuordnen', buchungId: b.json().id, betragCent: 154_700 })).statusCode).toBe(201);
    expect((await get(`/api/rechnungen/${r.id}`)).offenCent).toBe(0);
    expect((await ctx.app.inject({ method: 'DELETE', url: `/api/buchungen/${b.json().id}` })).statusCode).toBe(409);
    const z = (await get(`/api/rechnungen/${r.id}`)).zuordnungen[0];
    await post(`/api/zuordnungen/${z.id}/loesen`, { datum: '2026-11-11' });
    expect((await get(`/api/rechnungen/${r.id}`)).offenCent).toBe(154_700);
    expect((await ctx.app.inject({ method: 'DELETE', url: `/api/buchungen/${b.json().id}` })).statusCode).toBe(204);
  });
});

describe('Ausbuchen', () => {
  it('Rest bis zur Bagatellgrenze, Ist: 2406 und 1766', async () => {
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 154_224 });
    const res = await post(`/api/rechnungen/${r.id}/ausbuchen`, { art: 'rest', datum: '2026-11-10' });
    expect(res.statusCode, res.body).toBe(204);
    const d = await get(`/api/rechnungen/${r.id}`);
    expect(d).toMatchObject({ offenCent: 0, zahlstatus: 'ausgebucht' });
    const z = d.zuordnungen.find((x: { art: string }) => x.art === 'ausbuchung');
    expect(zeilen(await get(`/api/buchungen/${z.buchungId}`))).toEqual([['2406', 'soll', 400], ['1766', 'soll', 76], ['1400', 'haben', 476]]);
  });

  it('Rest über der Grenze und Verlust ohne Begründung abgelehnt', async () => {
    const r = await feste();
    expect((await post(`/api/rechnungen/${r.id}/ausbuchen`, { art: 'rest', datum: '2026-11-10' })).statusCode).toBe(400);
    expect((await post(`/api/rechnungen/${r.id}/ausbuchen`, { art: 'verlust', datum: '2026-11-10' })).statusCode).toBe(400);
    expect((await post(`/api/rechnungen/${r.id}/ausbuchen`, { art: 'verlust', datum: '2026-11-10', begruendung: 'Insolvenz' })).statusCode).toBe(204);
  });
});

describe('Erstattung einer Rechnungskorrektur', () => {
  it('Ausgang 1400 an 1200, bei Ist 1776 an 1766', async () => {
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 154_700 });
    const k = (await post(`/api/rechnungen/${r.id}/korrektur`)).json();
    await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${k.id}`, payload: { kundeId: 1, rechnungsdatum: '2026-11-12', leistungVon: '2026-10-01', preisart: 'netto', positionen: [{ text: 'Nachlass', mengeMilli: 1000, preisCent: 10_000, steuersatz: 19, erloeskonto: '8400' }] } });
    const kf = (await post(`/api/rechnungen/${k.id}/festschreiben`)).json();
    expect(kf.offenCent).toBe(-11_900);
    await post(`/api/rechnungen/${k.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-14', betragCent: 11_900 });
    const d = await get(`/api/rechnungen/${k.id}`);
    expect(d.offenCent).toBe(0);
    expect(zeilen(await get(`/api/buchungen/${d.zuordnungen.at(-1).buchungId}`))).toEqual([['1400', 'soll', 11_900], ['1776', 'soll', 1_900], ['1200', 'haben', 11_900], ['1766', 'haben', 1_900]]);
  });
});

describe('Storno mit Zahlung', () => {
  it('Stornorechnung wird abgelehnt, solange der Rechnung eine Zahlung zugeordnet ist', async () => {
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 50_000 });
    expect((await post(`/api/rechnungen/${r.id}/storno`)).statusCode).toBe(400);
    expect(ctx.db.prepare(`SELECT COUNT(*) AS n FROM rechnung WHERE art = 'storno'`).get()).toEqual({ n: 0 });
  });
});
