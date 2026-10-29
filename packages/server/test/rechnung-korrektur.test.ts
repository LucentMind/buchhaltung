import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { entwurf, rechnungsApp, type RechnungsKontext } from './rechnungHelfer';

let ctx: RechnungsKontext;
beforeEach(async () => { ctx = await rechnungsApp(); });
afterEach(async () => ctx.aufraeumen());

const post = (url: string, payload: object = {}) => ctx.app.inject({ method: 'POST', url, payload });
const festeRechnung = async () => (await post(`/api/rechnungen/${(await entwurf(ctx.app)).id}/festschreiben`)).json();

describe('Rechnungskorrektur', () => {
  it('Entwurf mit Positionen der Ursprungsrechnung; verrechnet mit dem offenen Betrag', async () => {
    const r = await festeRechnung();
    const k = (await post(`/api/rechnungen/${r.id}/korrektur`)).json();
    expect(k).toMatchObject({ art: 'korrektur', bezugId: r.id, status: 'entwurf', betreff: 'Rechnungskorrektur zu R-00012' });
    const geaendert = await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${k.id}`, payload: { kundeId: 1, betreff: k.betreff, rechnungsdatum: '2026-11-05', leistungVon: '2026-10-01', leistungBis: '2026-10-31', preisart: 'netto', positionen: [{ text: 'Nachlass Oktober', mengeMilli: 1000, preisCent: 30_000, steuersatz: 19, erloeskonto: '8400' }] } });
    expect(geaendert.statusCode).toBe(200);
    const fest = (await post(`/api/rechnungen/${k.id}/festschreiben`)).json();
    expect(fest).toMatchObject({ nummer: 'R-00013', bruttoCent: 35_700, offenCent: 0, zahlstatus: 'bezahlt' });
    const original = (await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${r.id}` })).json();
    expect(original).toMatchObject({ offenCent: 119_000, zahlstatus: 'teilbezahlt' });
    const b = (await ctx.app.inject({ method: 'GET', url: `/api/buchungen/${fest.buchungId}` })).json();
    expect(b.zeilen.map((z: { konto: string; seite: string; betragCent: number }) => [z.konto, z.seite, z.betragCent])).toEqual([['8400', 'soll', 30_000], ['1766', 'soll', 5_700], ['1400', 'haben', 35_700]]);
  });

  it('lehnt einen anderen Kunden und eine höhere Summe als die Ursprungsrechnung ab', async () => {
    const r = await festeRechnung();
    const k = (await post(`/api/rechnungen/${r.id}/korrektur`)).json();
    await post('/api/kunden', { typ: 'unternehmen', name: 'Andere GmbH' });
    const pos = [{ text: 'X', mengeMilli: 1000, preisCent: 200_000, steuersatz: 19, erloeskonto: '8400' }];
    expect((await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${k.id}`, payload: { kundeId: 2, rechnungsdatum: '2026-11-05', leistungVon: '2026-10-01', preisart: 'netto', positionen: pos } })).statusCode).toBe(400);
    await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${k.id}`, payload: { kundeId: 1, rechnungsdatum: '2026-11-05', leistungVon: '2026-10-01', preisart: 'netto', positionen: pos } });
    expect((await post(`/api/rechnungen/${k.id}/festschreiben`)).statusCode).toBe(400);
  });
});

describe('Storno', () => {
  it('Stornorechnung mit eigener Nummer, Ursprung storniert, beide ausgeglichen', async () => {
    const r = await festeRechnung();
    const s = await post(`/api/rechnungen/${r.id}/storno`, { datum: '2026-11-04' });
    expect(s.statusCode, s.body).toBe(200);
    expect(s.json()).toMatchObject({ art: 'storno', nummer: 'R-00013', rechnungsdatum: '2026-11-04', offenCent: 0, zahlstatus: 'storniert' });
    expect((await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${r.id}` })).json()).toMatchObject({ status: 'storniert', offenCent: 0, zahlstatus: 'storniert' });
    expect((await post(`/api/rechnungen/${r.id}/storno`)).statusCode).toBe(400);
  });
});

describe('Altposten', () => {
  it('bucht die Forderung im offenen Jahr', async () => {
    const res = await post('/api/rechnungen/altposten', { kundeId: 1, nummer: 'R-00011', rechnungsdatum: '2026-06-19', leistungVon: '2026-06-01', leistungBis: '2026-06-30', faelligAm: '2026-07-03', buchen: true, saetze: [{ satz: 19, nettoCent: 130_000, steuerCent: 24_700, erloeskonto: '8400' }] });
    expect(res.statusCode, res.body).toBe(201);
    const a = res.json();
    expect(a).toMatchObject({ art: 'altposten', nummer: 'R-00011', status: 'festgeschrieben', offenCent: 154_700, altpostenGebucht: true, ueberfaelligTage: 122 });
    const b = (await ctx.app.inject({ method: 'GET', url: `/api/buchungen/${a.buchungId}` })).json();
    expect(b.zeilen.map((z: { konto: string }) => z.konto)).toEqual(['1400', '8400', '1766']);
    // Altposten belegen keine Nummer im Kreis.
    expect((await post(`/api/rechnungen/${(await entwurf(ctx.app)).id}/berechnen`)).json().naechsteNummer).toBe('R-00012');
  });

  it('Saldovortrag: keine Buchung, doppelte Nummer abgelehnt', async () => {
    const e = { kundeId: 1, nummer: 'R-00004', rechnungsdatum: '2025-11-11', leistungVon: '2025-10-01', faelligAm: '2025-11-25', buchen: false, saetze: [{ satz: 19, nettoCent: 130_000, steuerCent: 24_700, erloeskonto: '8400' }] };
    const a = (await post('/api/rechnungen/altposten', e)).json();
    expect(a).toMatchObject({ buchungId: null, altpostenGebucht: false, offenCent: 154_700 });
    expect((await post('/api/rechnungen/altposten', e)).statusCode).toBe(400);
  });
});
