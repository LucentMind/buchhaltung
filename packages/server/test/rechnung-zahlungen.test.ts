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

const soll = async () => {
  const st = await get('/api/stammdaten');
  expect((await ctx.app.inject({ method: 'PUT', url: '/api/stammdaten', payload: { ...st, versteuerung: 'soll' } })).statusCode).toBe(200);
};
const fremd = async (betragCent: number) => {
  const b = await post('/api/buchungen', { art: 'manuell', datum: '2026-11-10', text: 'Kundenfirma Zahlung', zeilen: [{ konto: '1200', seite: 'soll', betragCent }, { konto: '1400', seite: 'haben', betragCent }] });
  expect(b.statusCode, b.body).toBe(201);
  return b.json().id as number;
};
const zuordnen = (rechnungId: number, buchungId: number, betragCent: number) => post(`/api/rechnungen/${rechnungId}/zahlungen`, { art: 'zuordnen', buchungId, betragCent });

describe('Zuordnen nur echter fremder Zahlungseingänge', () => {
  it('eigene Zahlung mit Überzahlung lässt sich keiner zweiten Rechnung zuordnen', async () => {
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 155_700 });
    const buchungId = (await get(`/api/rechnungen/${r.id}`)).zuordnungen[0].buchungId;
    const r2 = await feste(10_000);
    const res = await zuordnen(r2.id, buchungId, 1_000);
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('Rechnungsdienst');
    expect((await get(`/api/rechnungen/${r2.id}`)).offenCent).toBe(11_900);
  });

  it('Forderungsbuchung einer Rechnungskorrektur lässt sich nicht zuordnen', async () => {
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 154_700 });
    const k = (await post(`/api/rechnungen/${r.id}/korrektur`)).json();
    await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${k.id}`, payload: { kundeId: 1, rechnungsdatum: '2026-11-12', leistungVon: '2026-10-01', preisart: 'netto', positionen: [{ text: 'Nachlass', mengeMilli: 1000, preisCent: 10_000, steuersatz: 19, erloeskonto: '8400' }] } });
    const kf = (await post(`/api/rechnungen/${k.id}/festschreiben`)).json();
    const r2 = await feste(10_000);
    const res = await zuordnen(r2.id, kf.buchungId, 11_900);
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('Forderungsbuchung');
    expect((await get(`/api/rechnungen/${r2.id}`)).offenCent).toBe(11_900);
  });

  it('stornierte fremde Buchung und ihre Stornobuchung lassen sich nicht zuordnen', async () => {
    const r = await feste();
    const b = await fremd(154_700);
    const s = await post(`/api/buchungen/${b}/storno`, { datum: '2026-11-11' });
    expect(s.statusCode, s.body).toBe(201);
    const res = await zuordnen(r.id, b, 154_700);
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('ist storniert');
    expect((await zuordnen(r.id, s.json().id, 154_700)).statusCode).toBe(400);
    expect((await get(`/api/rechnungen/${r.id}`)).offenCent).toBe(154_700);
  });

  it('Ist-Umbuchung einer Zuordnung lässt sich nicht zuordnen', async () => {
    const r = await feste();
    expect((await zuordnen(r.id, await fremd(154_700), 100_000)).statusCode).toBe(201);
    const z = (await get(`/api/rechnungen/${r.id}`)).zuordnungen[0];
    const { u } = ctx.db.prepare('SELECT umbuchung_id AS u FROM zahlung_zuordnung WHERE id = ?').get(z.id) as { u: number };
    const res = await zuordnen(r.id, u, 1);
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('Umbuchung');
  });

  it('Zuordnung über den freien Betrag auf 1400 hinaus abgelehnt', async () => {
    const r = await feste();
    const r2 = await feste();
    const b = await fremd(154_700);
    expect((await zuordnen(r.id, b, 100_000)).statusCode).toBe(201);
    const res = await zuordnen(r2.id, b, 54_701);
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('54700');
    expect((await zuordnen(r2.id, b, 54_700)).statusCode).toBe(201);
  });
});

describe('Lösen je Zuordnung', () => {
  it('zwei Zuordnungen derselben fremden Buchung an dieselbe Soll-Rechnung einzeln lösbar, zweites Lösen abgelehnt', async () => {
    await soll();
    const r = await feste();
    const b = await fremd(1_000);
    expect((await zuordnen(r.id, b, 500)).statusCode).toBe(201);
    expect((await zuordnen(r.id, b, 500)).statusCode).toBe(201);
    const [a, bz] = (await get(`/api/rechnungen/${r.id}`)).zuordnungen;
    expect((await post(`/api/zuordnungen/${a.id}/loesen`, { datum: '2026-11-11' })).statusCode).toBe(204);
    const zweit = await post(`/api/zuordnungen/${a.id}/loesen`, { datum: '2026-11-11' });
    expect(zweit.statusCode).toBe(400);
    expect(zweit.body).toContain('Die Zahlung ist bereits gelöst');
    expect((await get(`/api/rechnungen/${r.id}`)).offenCent).toBe(154_200);
    expect((await post(`/api/zuordnungen/${bz.id}/loesen`, { datum: '2026-11-11' })).statusCode).toBe(204);
    expect((await get(`/api/rechnungen/${r.id}`)).offenCent).toBe(154_700);
    expect(ctx.db.prepare(`SELECT storno_fuer_zuordnung_id AS s FROM zahlung_zuordnung WHERE art = 'zahlung_storno' ORDER BY id`).all()).toEqual([{ s: a.id }, { s: bz.id }]);
  });

  it('eigene Zahlung: Gegenzeilen verweisen auf die gelöste Zeile, zweites Lösen abgelehnt', async () => {
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 155_700 });
    const ids = (ctx.db.prepare('SELECT id FROM zahlung_zuordnung ORDER BY id').all() as { id: number }[]).map((x) => x.id);
    expect((await post(`/api/zuordnungen/${ids[0]}/loesen`, { datum: '2026-11-11' })).statusCode).toBe(204);
    expect(ctx.db.prepare('SELECT storno_fuer_zuordnung_id AS s FROM zahlung_zuordnung WHERE id > ? ORDER BY id').all(ids[1])).toEqual([{ s: ids[0] }, { s: ids[1] }]);
    const zweit = await post(`/api/zuordnungen/${ids[0]}/loesen`, { datum: '2026-11-11' });
    expect(zweit.statusCode).toBe(400);
    expect(zweit.body).toContain('Die Zahlung ist bereits gelöst');
    expect(await get('/api/kunden/1/guthaben')).toEqual({ guthabenCent: 0 });
  });

  it('verrechnetes Guthaben verhindert das Lösen mit klarer Meldung', async () => {
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 155_700 });
    const z = (await get(`/api/rechnungen/${r.id}`)).zuordnungen[0];
    const r2 = await feste(10_000);
    expect((await post('/api/kunden/1/guthaben/verrechnen', { rechnungId: r2.id, betragCent: 1_000, datum: '2026-11-13' })).statusCode).toBe(204);
    const res = await post(`/api/zuordnungen/${z.id}/loesen`, { datum: '2026-11-14' });
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('Das Guthaben aus dieser Zahlung ist bereits verrechnet; die Zahlung lässt sich nicht mehr lösen');
  });
});

describe('Guthaben', () => {
  it('Verrechnung aus Guthaben ist markiert, Korrektur-Verrechnung nicht', async () => {
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 155_700 });
    const r2 = await feste(10_000);
    expect((await post('/api/kunden/1/guthaben/verrechnen', { rechnungId: r2.id, betragCent: 1_000, datum: '2026-11-13' })).statusCode).toBe(204);
    const k = (await post(`/api/rechnungen/${r2.id}/korrektur`)).json();
    await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${k.id}`, payload: { kundeId: 1, rechnungsdatum: '2026-11-14', leistungVon: '2026-10-01', preisart: 'netto', positionen: [{ text: 'Nachlass', mengeMilli: 1000, preisCent: 1_000, steuersatz: 19, erloeskonto: '8400' }] } });
    const kf = await post(`/api/rechnungen/${k.id}/festschreiben`);
    expect(kf.statusCode, kf.body).toBe(200);
    expect(ctx.db.prepare(`SELECT rechnung_id AS r, aus_guthaben AS g FROM zahlung_zuordnung WHERE art = 'verrechnung' ORDER BY id`).all())
      .toEqual([{ r: r2.id, g: 1 }, { r: r2.id, g: 0 }, { r: k.id, g: 0 }]);
  });

  it('unbekannter Kunde: 404', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: '/api/kunden/999/guthaben' })).statusCode).toBe(404);
  });

  it('Erstattung bringt das Guthaben auf null und bucht 1400 an 1200', async () => {
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 155_700 });
    const res = await post('/api/kunden/1/guthaben/erstatten', { finanzkonto: '1200', datum: '2026-11-12', betragCent: 1_000 });
    expect(res.statusCode, res.body).toBe(204);
    expect(await get('/api/kunden/1/guthaben')).toEqual({ guthabenCent: 0 });
    const { b } = ctx.db.prepare('SELECT buchung_id AS b FROM zahlung_zuordnung ORDER BY id DESC LIMIT 1').get() as { b: number };
    expect(zeilen(await get(`/api/buchungen/${b}`))).toEqual([['1400', 'soll', 1_000], ['1200', 'haben', 1_000]]);
  });
});

describe('Versteuerung bei Zahlungen', () => {
  it('Soll-Rechnung: Zahlung bucht keine 1766/1776', async () => {
    await soll();
    const r = await feste();
    await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 154_700 });
    const d = await get(`/api/rechnungen/${r.id}`);
    expect(d.offenCent).toBe(0);
    expect(zeilen(await get(`/api/buchungen/${d.zuordnungen[0].buchungId}`))).toEqual([['1200', 'soll', 154_700], ['1400', 'haben', 154_700]]);
  });

  it('Ist-Rechnung: Zuordnen erzeugt eigene Umbuchung, Lösen storniert sie', async () => {
    const r = await feste();
    const b = await fremd(154_700);
    expect((await zuordnen(r.id, b, 154_700)).statusCode).toBe(201);
    expect(zeilen(await get(`/api/buchungen/${b}`))).toEqual([['1200', 'soll', 154_700], ['1400', 'haben', 154_700]]);
    const z = (await get(`/api/rechnungen/${r.id}`)).zuordnungen[0];
    const { u } = ctx.db.prepare('SELECT umbuchung_id AS u FROM zahlung_zuordnung WHERE id = ?').get(z.id) as { u: number };
    expect(zeilen(await get(`/api/buchungen/${u}`))).toEqual([['1766', 'soll', 24_700], ['1776', 'haben', 24_700]]);
    expect((await post(`/api/zuordnungen/${z.id}/loesen`, { datum: '2026-11-11' })).statusCode).toBe(204);
    const { s } = ctx.db.prepare(`SELECT umbuchung_id AS s FROM zahlung_zuordnung WHERE art = 'zahlung_storno'`).get() as { s: number };
    const storno = await get(`/api/buchungen/${s}`);
    expect(storno.stornoFuerId).toBe(u);
    expect(zeilen(storno)).toEqual([['1776', 'soll', 24_700], ['1766', 'haben', 24_700]]);
  });
});

describe('Datum nicht vor dem Rechnungsdatum', () => {
  const vorDatum = (res: { statusCode: number; body: string }) => {
    expect(res.statusCode, res.body).toBe(400);
    expect(res.body).toContain('vor dem Rechnungsdatum');
  };

  it('Zahlung erfassen, zuordnen, ausbuchen und Guthaben verrechnen', async () => {
    const r = await feste();
    vorDatum(await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-01', betragCent: 1_000 }));
    const b = await post('/api/buchungen', { art: 'manuell', datum: '2026-11-01', text: 'Kundenfirma Zahlung', zeilen: [{ konto: '1200', seite: 'soll', betragCent: 1_000 }, { konto: '1400', seite: 'haben', betragCent: 1_000 }] });
    vorDatum(await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'zuordnen', buchungId: b.json().id, betragCent: 1_000 }));
    vorDatum(await post(`/api/rechnungen/${r.id}/ausbuchen`, { art: 'verlust', datum: '2026-11-01', begruendung: 'Insolvenz' }));
    expect((await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-02', betragCent: 155_700 })).statusCode).toBe(201);
    const r2 = await feste(10_000);
    vorDatum(await post('/api/kunden/1/guthaben/verrechnen', { rechnungId: r2.id, betragCent: 1_000, datum: '2026-11-01' }));
    expect((await post('/api/kunden/1/guthaben/verrechnen', { rechnungId: r2.id, betragCent: 1_000, datum: '2026-11-02' })).statusCode).toBe(204);
  });
});
