import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { entwurf, rechnungsApp, type RechnungsKontext } from './rechnungHelfer';

let ctx: RechnungsKontext;
beforeEach(async () => { ctx = await rechnungsApp(Date.UTC(2026, 11, 1, 10)); });
afterEach(async () => ctx.aufraeumen());

const post = (url: string, payload: object = {}) => ctx.app.inject({ method: 'POST', url, payload });
const get = (url: string) => ctx.app.inject({ method: 'GET', url });

describe('Mahnungen', () => {
  it('Vorschlag, Stufe 1, PDF; Stufe 2 erst nach Ablauf der Frist', async () => {
    const r = (await post(`/api/rechnungen/${(await entwurf(ctx.app)).id}/festschreiben`)).json();
    const v = (await get(`/api/rechnungen/${r.id}/mahnungen/vorschlag`)).json();
    expect(v).toMatchObject({ stufe: 1, datum: '2026-12-01', frist: '2026-12-11', offenCent: 154_700, warnung: null });
    expect(v.text).toContain('R-00012 vom 02.11.2026');
    const m = await post(`/api/rechnungen/${r.id}/mahnungen`, { datum: v.datum, frist: v.frist, text: v.text });
    expect(m.statusCode, m.body).toBe(201);
    const pdf = await get(`/api/mahnungen/${m.json().id}/datei`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const v2 = (await get(`/api/rechnungen/${r.id}/mahnungen/vorschlag`)).json();
    expect(v2).toMatchObject({ stufe: 2 });
    expect(v2.warnung).toMatch(/11\.12\.2026/);
    expect((await post(`/api/rechnungen/${r.id}/mahnungen`, { datum: '2026-12-01', frist: '2026-12-11', text: 'x' })).statusCode).toBe(400);
    expect((await post(`/api/rechnungen/${r.id}/mahnungen`, { datum: '2026-12-01', frist: '2026-12-11', text: 'x', frueher: true })).statusCode).toBe(201);
    expect((await get(`/api/rechnungen/${r.id}`)).json().mahnstufe).toBe(2);
  });

  it('nicht fällige und bezahlte Rechnungen werden nicht gemahnt', async () => {
    const r = (await post(`/api/rechnungen/${(await entwurf(ctx.app, { rechnungsdatum: '2026-11-30' })).id}/festschreiben`)).json();
    expect((await get(`/api/rechnungen/${r.id}/mahnungen/vorschlag`)).statusCode).toBe(400);
    const alt = (await post(`/api/rechnungen/${(await entwurf(ctx.app)).id}/festschreiben`)).json();
    await post(`/api/rechnungen/${alt.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-30', betragCent: 154_700 });
    expect((await post(`/api/rechnungen/${alt.id}/mahnungen`, { datum: '2026-12-01', frist: '2026-12-11', text: 'x' })).statusCode).toBe(400);
  });
});
