import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { entwurf, rechnungsApp, type RechnungsKontext } from './rechnungHelfer';

let ctx: RechnungsKontext;
beforeEach(async () => { ctx = await rechnungsApp(); });
afterEach(async () => ctx.aufraeumen());

const send = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => ctx.app.inject({ method, url, ...(payload ? { payload } : {}) });
const json = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => {
  const res = await send(method, url, payload);
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json();
};
const projekt = async (name: string, kuerzel: string) => (await json('POST', '/api/projekte', { name, kuerzel, startDatum: '2025-01-01' })).id as number;
const POS = { text: 'X', mengeMilli: 1000, einheit: 'C62' as const, preisCent: 100_000, steuersatz: 19 as const, befreiungsgrund: '', erloeskonto: '8400', artikelId: null };

async function kundeMitStandard(projektId: number | null) {
  const k = ((await json('GET', '/api/kunden')) as { id: number }[]).find((x) => x.id === 1)!;
  const { id: _id, nummer, ...rest } = k as Record<string, unknown>;
  return json('PUT', '/api/kunden/1', { ...rest, nummer, standardProjektId: projektId });
}

describe('Vorlage und Kunde speichern ihr Projekt', () => {
  it('Vorlage', async () => {
    const alpha = await projekt('Alpha', 'AL');
    const v = await json('POST', '/api/vorlagen', { name: 'Gebühr', gegenkonto: '4970', richtung: 'ausgabe', projektId: alpha });
    expect(v.projektId).toBe(alpha);
    expect((await json('PUT', `/api/vorlagen/${v.id}`, { name: 'Gebühr', gegenkonto: '4970', richtung: 'ausgabe', projektId: null })).projektId).toBeNull();
  });

  it('Kunde: Standardprojekt, nur aktive Projekte neu wählbar', async () => {
    const alpha = await projekt('Alpha', 'AL');
    expect((await kundeMitStandard(alpha)).standardProjektId).toBe(alpha);
    await json('PUT', `/api/projekte/${alpha}`, { name: 'Alpha', kuerzel: 'AL', startDatum: '2025-01-01', status: 'beendet' });
    expect((await kundeMitStandard(alpha)).standardProjektId).toBe(alpha);
    const beta = await projekt('Beta', 'BE');
    await json('PUT', `/api/projekte/${beta}`, { name: 'Beta', kuerzel: 'BE', startDatum: '2025-01-01', status: 'ruhend' });
    expect((await send('PUT', '/api/kunden/1', { ...(await json('GET', '/api/kunden'))[0], standardProjektId: beta })).statusCode).toBe(400);
  });
});

describe('Rechnung', () => {
  it('Entwurf übernimmt das Standardprojekt; Festschreiben setzt es an der Buchung', async () => {
    const alpha = await projekt('Alpha', 'AL');
    await kundeMitStandard(alpha);
    const e = await entwurf(ctx.app, { positionen: [POS] });
    expect(e.projektId).toBe(alpha);
    const r = await json('POST', `/api/rechnungen/${e.id}/festschreiben`, {});
    expect(r).toMatchObject({ projektId: alpha, buchungProjektId: alpha });
    expect((await json('GET', `/api/buchungen/${r.buchungId}`)).projektId).toBe(alpha);
  });

  it('ausdrücklich allgemein bleibt allgemein; Korrektur und Storno übernehmen das Projekt der Bezugsrechnung', async () => {
    const alpha = await projekt('Alpha', 'AL');
    await kundeMitStandard(alpha);
    const allgemein = await entwurf(ctx.app, { positionen: [POS], projektId: null });
    expect(allgemein.projektId).toBeNull();
    const fest = await json('POST', `/api/rechnungen/${(await entwurf(ctx.app, { positionen: [POS] })).id}/festschreiben`, {});
    const k = await json('POST', `/api/rechnungen/${fest.id}/korrektur`, {});
    expect(k.projektId).toBe(alpha);
    const s = await json('POST', `/api/rechnungen/${fest.id}/storno`, {});
    expect(s).toMatchObject({ projektId: alpha, buchungProjektId: alpha });
  });

  it('Ausbuchung als Forderungsverlust bekommt das Projekt der Rechnung', async () => {
    const alpha = await projekt('Alpha', 'AL');
    await kundeMitStandard(alpha);
    const fest = await json('POST', `/api/rechnungen/${(await entwurf(ctx.app, { positionen: [POS] })).id}/festschreiben`, {});
    expect((await send('POST', `/api/rechnungen/${fest.id}/ausbuchen`, { art: 'verlust', datum: '2026-11-10', begruendung: 'Insolvenz' })).statusCode).toBeLessThan(300);
    const d = await json('GET', `/api/rechnungen/${fest.id}`);
    const ausbuchung = d.zuordnungen.find((z: { art: string }) => z.art === 'ausbuchung');
    expect((await json('GET', `/api/buchungen/${ausbuchung.buchungId}`)).projektId).toBe(alpha);
  });
});
