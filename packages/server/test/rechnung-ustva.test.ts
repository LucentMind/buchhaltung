import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ustWerte } from '../src/dienste/auswertungen';
import { saldoBis } from '../src/dienste/salden';
import { entwurf, rechnungsApp, type RechnungsKontext } from './rechnungHelfer';

let ctx: RechnungsKontext;
beforeEach(async () => { ctx = await rechnungsApp(); });
afterEach(async () => ctx.aufraeumen());

const post = (url: string, payload: object = {}) => ctx.app.inject({ method: 'POST', url, payload });
const monat = (m: string) => ustWerte(ctx.db, `2026-${m}-01`, `2026-${m}-${m === '04' ? '30' : '31'}`);
const get = async (url: string) => (await ctx.app.inject({ method: 'GET', url })).json();

async function rechnungImMaerz() {
  const r = await entwurf(ctx.app, { rechnungsdatum: '2026-03-10', leistungVon: '2026-03-01', leistungBis: '2026-03-31' });
  return (await post(`/api/rechnungen/${r.id}/festschreiben`)).json();
}

describe('Voranmeldung bei Ist-Versteuerung', () => {
  it('Bemessungsgrundlage und Steuer im Zahlungsmonat, nicht im Rechnungsmonat', async () => {
    const r = await rechnungImMaerz();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-04-15', betragCent: 154_700 });
    expect(monat('03')).toMatchObject({ umsatz19Cent: 0, ust19GebuchtCent: 0 });
    expect(monat('04')).toMatchObject({ umsatz19Cent: 130_000, ust19GebuchtCent: 24_700 });
  });

  it('Teilzahlungen über zwei Monate, Summe = Jahr', async () => {
    const r = await rechnungImMaerz();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-04-15', betragCent: 50_000 });
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-05-15', betragCent: 104_700 });
    const a = monat('04');
    const m = monat('05');
    expect(a.umsatz19Cent + m.umsatz19Cent).toBe(130_000);
    expect(a.ust19GebuchtCent + m.ust19GebuchtCent).toBe(24_700);
    expect(ustWerte(ctx.db, '2026-01-01', '2026-12-31')).toMatchObject({ umsatz19Cent: 130_000, ust19GebuchtCent: 24_700 });
  });

  it('gelöste Zahlung mindert den Folgemonat', async () => {
    const r = await rechnungImMaerz();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-04-15', betragCent: 154_700 });
    const z = (await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${r.id}` })).json().zuordnungen[0];
    await post(`/api/zuordnungen/${z.id}/loesen`, { datum: '2026-05-02' });
    expect(monat('04').umsatz19Cent).toBe(130_000);
    expect(monat('05')).toMatchObject({ umsatz19Cent: -130_000, ust19GebuchtCent: -24_700 });
  });

  it('Soll-Versteuerung: im Rechnungsmonat', async () => {
    const st = (await ctx.app.inject({ method: 'GET', url: '/api/stammdaten' })).json();
    await ctx.app.inject({ method: 'PUT', url: '/api/stammdaten', payload: { ...st, versteuerung: 'soll' } });
    const r = await rechnungImMaerz();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-04-15', betragCent: 154_700 });
    expect(monat('03')).toMatchObject({ umsatz19Cent: 130_000, ust19GebuchtCent: 24_700 });
    expect(monat('04')).toMatchObject({ umsatz19Cent: 0, ust19GebuchtCent: 0 });
  });
});

const pos = (steuersatz: 19 | 7, preisCent: number) => ({ text: `Leistung ${steuersatz}`, mengeMilli: 1000, einheit: 'C62' as const, preisCent, steuersatz, befreiungsgrund: '', artikelId: null, erloeskonto: steuersatz === 19 ? '8400' : '8300' });

async function festschreiben(positionen: ReturnType<typeof pos>[], rechnungsdatum: string) {
  const r = await entwurf(ctx.app, { rechnungsdatum, leistungVon: rechnungsdatum, leistungBis: rechnungsdatum, positionen });
  const res = await post(`/api/rechnungen/${r.id}/festschreiben`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

async function korrektur(ursprungId: number, positionen: ReturnType<typeof pos>[], rechnungsdatum: string) {
  const k = (await post(`/api/rechnungen/${ursprungId}/korrektur`)).json();
  const put = await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${k.id}`, payload: { kundeId: 1, betreff: k.betreff, rechnungsdatum, leistungVon: rechnungsdatum, leistungBis: rechnungsdatum, preisart: 'netto', positionen } });
  expect(put.statusCode, put.body).toBe(200);
  const res = await post(`/api/rechnungen/${k.id}/festschreiben`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const zahle = (rechnungId: number, datum: string, betragCent: number) => post(`/api/rechnungen/${rechnungId}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum, betragCent });

describe('Korrektur bei gemischten Steuersätzen', () => {
  it('teilt die Anteile nach der Korrektur auf, nicht nach den Brutto-Anteilen der Ursprungsrechnung', async () => {
    const r = await festschreiben([pos(19, 10_000), pos(7, 10_000)], '2026-03-10');
    await korrektur(r.id, [pos(7, 10_000)], '2026-03-20');
    expect((await zahle(r.id, '2026-04-15', 11_900)).statusCode).toBe(201);
    expect(monat('04')).toMatchObject({ umsatz19Cent: 10_000, umsatz7Cent: 0, ust19GebuchtCent: 1_900, ust7GebuchtCent: 0 });
    expect(saldoBis(ctx.db, '1761', '2026-12-31')).toBe(0);
    expect(saldoBis(ctx.db, '1766', '2026-12-31')).toBe(0);
  });
});

describe('Versteuerungsart von Korrektur und Storno', () => {
  const schluessel = (buchungId: number) =>
    (ctx.db.prepare(`SELECT DISTINCT s.code FROM buchungszeile z JOIN steuerschluessel s ON s.id = z.steuerschluessel_id WHERE z.buchung_id = ? ORDER BY s.code`).all(buchungId) as { code: string }[]).map((x) => x.code);
  const kontenDerBuchung = (buchungId: number) =>
    (ctx.db.prepare(`SELECT k.nummer FROM buchungszeile z JOIN konto k ON k.id = z.konto_id WHERE z.buchung_id = ? ORDER BY z.id`).all(buchungId) as { nummer: string }[]).map((x) => x.nummer);

  it('Korrektur übernimmt die eingefrorene Versteuerung der Ursprungsrechnung', async () => {
    const r = await festschreiben([pos(19, 10_000)], '2026-03-10');
    ctx.db.prepare(`UPDATE stammdaten SET versteuerung = 'soll' WHERE id = 1`).run();
    const k = await korrektur(r.id, [pos(19, 4_000)], '2026-03-20');
    expect(ctx.db.prepare('SELECT versteuerung FROM rechnung WHERE id = ?').get(k.id)).toEqual({ versteuerung: 'ist' });
    expect(schluessel(k.buchungId)).toEqual(['UST19_NF']);
    expect(kontenDerBuchung(k.buchungId)).toContain('1766');
    expect(kontenDerBuchung(k.buchungId)).not.toContain('1776');
  });

  it('Storno übernimmt die eingefrorene Versteuerung der Ursprungsrechnung', async () => {
    const r = await festschreiben([pos(19, 10_000)], '2026-03-10');
    ctx.db.prepare(`UPDATE stammdaten SET versteuerung = 'soll' WHERE id = 1`).run();
    const s = (await post(`/api/rechnungen/${r.id}/storno`, { datum: '2026-03-20' })).json();
    expect(ctx.db.prepare('SELECT versteuerung FROM rechnung WHERE id = ?').get(s.id)).toEqual({ versteuerung: 'ist' });
    expect(schluessel(s.buchungId)).toEqual(['UST19_NF']);
    expect(kontenDerBuchung(s.buchungId)).toContain('1766');
  });
});

describe('Zählregeln der Ist-Bemessung', () => {
  it('Guthaben-Verrechnung zählt ihr Netto im Monat der Verrechnung', async () => {
    const a = await festschreiben([pos(19, 130_000)], '2026-03-10');
    await zahle(a.id, '2026-04-15', 200_000);
    expect(await get('/api/kunden/1/guthaben')).toEqual({ guthabenCent: 45_300 });
    const b = await festschreiben([pos(19, 10_000)], '2026-04-20');
    expect((await post('/api/kunden/1/guthaben/verrechnen', { rechnungId: b.id, betragCent: 11_900, datum: '2026-05-10' })).statusCode).toBe(204);
    expect(monat('04')).toMatchObject({ umsatz19Cent: 130_000, ust19GebuchtCent: 24_700 });
    expect(monat('05')).toMatchObject({ umsatz19Cent: 10_000, ust19GebuchtCent: 1_900 });
  });

  it('Korrektur einer unbezahlten Rechnung fügt im Korrekturmonat nichts hinzu', async () => {
    const r = await festschreiben([pos(19, 130_000)], '2026-03-10');
    await korrektur(r.id, [pos(19, 30_000)], '2026-04-20');
    expect(monat('04')).toMatchObject({ umsatz19Cent: 0, ust19GebuchtCent: 0 });
    expect((await zahle(r.id, '2026-05-15', 119_000)).statusCode).toBe(201);
    expect(monat('05')).toMatchObject({ umsatz19Cent: 100_000, ust19GebuchtCent: 19_000 });
  });

  it('Ausbuchung des Rests fügt keine Bemessungsgrundlage hinzu', async () => {
    const r = await festschreiben([pos(19, 130_000)], '2026-03-10');
    await zahle(r.id, '2026-04-15', 154_224);
    const april = monat('04');
    expect((await post(`/api/rechnungen/${r.id}/ausbuchen`, { art: 'rest', datum: '2026-05-02' })).statusCode).toBe(204);
    expect(monat('05')).toMatchObject({ umsatz19Cent: 0, ust19GebuchtCent: 0 });
    expect(ustWerte(ctx.db, '2026-01-01', '2026-12-31').umsatz19Cent).toBe(april.umsatz19Cent);
  });

  it('Erstattung einer Korrektur nach voller Zahlung: negative Bemessung im Monat der negativen 1776-Bewegung', async () => {
    const r = await festschreiben([pos(19, 130_000)], '2026-03-10');
    await zahle(r.id, '2026-04-15', 154_700);
    const k = await korrektur(r.id, [pos(19, 30_000)], '2026-05-05');
    expect(k.offenCent).toBe(-35_700);
    expect((await zahle(k.id, '2026-05-20', 35_700)).statusCode).toBe(201);
    expect(monat('05')).toMatchObject({ umsatz19Cent: -30_000, ust19GebuchtCent: -5_700 });
    expect(monat('04')).toMatchObject({ umsatz19Cent: 130_000, ust19GebuchtCent: 24_700 });
  });
});
