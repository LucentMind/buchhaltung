import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ustWerte } from '../src/dienste/auswertungen';
import { entwurf, rechnungsApp, type RechnungsKontext } from './rechnungHelfer';

let ctx: RechnungsKontext;
beforeEach(async () => { ctx = await rechnungsApp(); });
afterEach(async () => ctx.aufraeumen());

const post = (url: string, payload: object = {}) => ctx.app.inject({ method: 'POST', url, payload });
const monat = (m: string) => ustWerte(ctx.db, `2026-${m}-01`, `2026-${m}-${m === '04' ? '30' : '31'}`);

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
