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

  const korrigiere = async (rid: number, positionen: object[]) => {
    const k = (await post(`/api/rechnungen/${rid}/korrektur`)).json();
    const res = await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${k.id}`, payload: { kundeId: 1, rechnungsdatum: '2026-11-05', leistungVon: '2026-10-01', preisart: 'netto', positionen } });
    expect(res.statusCode, res.body).toBe(200);
    return k.id as number;
  };
  const pos = (preisCent: number, steuersatz: 7 | 19) => ({ text: 'Nachlass', mengeMilli: 1000, preisCent, steuersatz, erloeskonto: steuersatz === 7 ? '8300' : '8400' });

  it('lehnt einen Steuersatz ab, den die Ursprungsrechnung nicht hat (auch nach Teilzahlung)', async () => {
    const r = await festeRechnung();
    expect((await post(`/api/rechnungen/${r.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: 50_000 })).statusCode).toBe(201);
    const kid = await korrigiere(r.id, [pos(10_000, 7)]);
    const b = (await post(`/api/rechnungen/${kid}/berechnen`)).json();
    expect(b.befunde).toContainEqual(expect.objectContaining({ feld: 'summe', text: 'Die Rechnung R-00012 enthält keine Positionen mit 7 % – eine Korrektur kann nur vorhandene Steuersätze mindern' }));
    expect((await post(`/api/rechnungen/${kid}/festschreiben`)).statusCode).toBe(400);
  });

  it('lehnt je Satz mehr ab, als nach früheren Korrekturen noch korrigierbar ist', async () => {
    const r = await festeRechnung();
    expect((await post(`/api/rechnungen/${(await korrigiere(r.id, [pos(100_000, 19)]))}/festschreiben`)).statusCode).toBe(200);
    const zuViel = await korrigiere(r.id, [pos(30_001, 19)]);
    const b = (await post(`/api/rechnungen/${zuViel}/berechnen`)).json();
    expect(b.befunde).toContainEqual(expect.objectContaining({ feld: 'summe', text: 'Die Korrektur übersteigt bei 19 % den noch korrigierbaren Nettobetrag der Rechnung R-00012 (300,00 €)' }));
    const passt = await korrigiere(r.id, [pos(30_000, 19)]);
    expect((await post(`/api/rechnungen/${passt}/festschreiben`)).statusCode).toBe(200);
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

  it('zweites Storno derselben Rechnung wird abgelehnt und hinterlässt keinen Entwurf', async () => {
    const r = await festeRechnung();
    expect((await post(`/api/rechnungen/${r.id}/storno`)).statusCode).toBe(200);
    expect((await post(`/api/rechnungen/${r.id}/storno`)).statusCode).toBe(400);
    expect(ctx.db.prepare(`SELECT COUNT(*) AS n FROM rechnung WHERE art = 'storno' AND status = 'entwurf'`).get()).toEqual({ n: 0 });
    expect(ctx.db.prepare(`SELECT COUNT(*) AS n FROM rechnung WHERE art = 'storno'`).get()).toEqual({ n: 1 });
  });

  it('lehnt ein ungültiges Datum ab', async () => {
    const r = await festeRechnung();
    expect((await post(`/api/rechnungen/${r.id}/storno`, { datum: '2026-02-30' })).statusCode).toBe(400);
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

  const altposten = (nummer: string) => ({ kundeId: 1, nummer, rechnungsdatum: '2025-11-11', leistungVon: '2025-10-01', faelligAm: '2025-11-25', buchen: false, saetze: [{ satz: 19, nettoCent: 130_000, steuerCent: 24_700, erloeskonto: '8400' }] });

  it('lehnt eine Nummer ab, die der Rechnungskreis noch vergeben würde', async () => {
    const res = await post('/api/rechnungen/altposten', altposten('R-00012'));
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('letzte vergebene Nummer anheben');
    expect((await post('/api/rechnungen/altposten', altposten('R-00011'))).statusCode).toBe(201);
    expect((await post('/api/rechnungen/altposten', altposten('ALT-2025-12'))).statusCode).toBe(201);
  });

  it('Format mit Jahr: nur Nummern des aktuellen Jahres hinter der letzten sind gesperrt', async () => {
    const e = (await ctx.app.inject({ method: 'GET', url: '/api/rechnung-einstellungen' })).json();
    expect((await ctx.app.inject({ method: 'PUT', url: '/api/rechnung-einstellungen', payload: { ...e, formatRechnung: 'RE-{JJJJ}-{N:3}' } })).statusCode).toBe(200);
    expect((await post('/api/rechnungen/altposten', altposten('RE-2026-001'))).statusCode).toBe(400);
    expect((await post('/api/rechnungen/altposten', altposten('RE-2025-001'))).statusCode).toBe(201);
  });

  it('Nummer des Altpostens kollidiert beim Festschreiben: 409, nach Anheben des Kreises klappt es', async () => {
    const a = (await post('/api/rechnungen/altposten', altposten('R-00005'))).json();
    ctx.db.prepare('UPDATE rechnung SET nummer = ? WHERE id = ?').run('R-00012', a.id);
    const e = await entwurf(ctx.app);
    const res = await post(`/api/rechnungen/${e.id}/festschreiben`);
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain('Die Nummer R-00012 ist bereits vergeben (Altposten); unter Einstellungen → Rechnungen die letzte vergebene Nummer anheben');
    expect((await ctx.app.inject({ method: 'GET', url: `/api/rechnungen/${e.id}` })).json()).toMatchObject({ status: 'entwurf', nummer: null });
    expect((await ctx.app.inject({ method: 'PUT', url: '/api/rechnung-einstellungen/letzte-nummer', payload: { kreis: 'rechnung', letzte: 12 } })).statusCode).toBe(204);
    const fest = await post(`/api/rechnungen/${e.id}/festschreiben`);
    expect(fest.statusCode, fest.body).toBe(200);
    expect(fest.json()).toMatchObject({ nummer: 'R-00013', status: 'festgeschrieben' });
  });
});

describe('Datum von Korrektur und Storno', () => {
  it('nicht vor dem Datum der Ursprungsrechnung', async () => {
    const r = await festeRechnung();
    const s = await post(`/api/rechnungen/${r.id}/storno`, { datum: '2026-11-01' });
    expect(s.statusCode).toBe(400);
    expect(s.body).toContain('vor dem Rechnungsdatum');
    const k = (await post(`/api/rechnungen/${r.id}/korrektur`)).json();
    const pos = [{ text: 'Nachlass', mengeMilli: 1000, preisCent: 1_000, steuersatz: 19, erloeskonto: '8400' }];
    expect((await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${k.id}`, payload: { kundeId: 1, rechnungsdatum: '2026-11-01', leistungVon: '2026-10-01', preisart: 'netto', positionen: pos } })).statusCode).toBe(200);
    const b = (await post(`/api/rechnungen/${k.id}/berechnen`)).json();
    expect(b.befunde).toContainEqual({ feld: 'rechnungsdatum', text: 'Das Datum liegt vor dem Rechnungsdatum der Rechnung R-00012 (02.11.2026)', ziel: 'rechnung' });
    expect((await post(`/api/rechnungen/${k.id}/festschreiben`)).statusCode).toBe(400);
  });
});

describe('Zahlungstext von Korrektur und Storno (BR-CO-25)', () => {
  it('leerer Zahlungstext ist ein Befund, der Standardtext nicht', async () => {
    const r = await festeRechnung();
    const k = (await post(`/api/rechnungen/${r.id}/korrektur`)).json();
    const payload = { kundeId: 1, rechnungsdatum: '2026-11-05', leistungVon: '2026-10-01', preisart: 'netto', positionen: [{ text: 'Nachlass', mengeMilli: 1000, preisCent: 1_000, steuersatz: 19, erloeskonto: '8400' }] };
    expect((await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${k.id}`, payload: { ...payload, zahlungstext: '  ' } })).statusCode).toBe(200);
    expect((await post(`/api/rechnungen/${k.id}/berechnen`)).json().befunde).toEqual([
      { feld: 'zahlungstext', text: 'Zahlungstext fehlt; eine Korrektur braucht Zahlungsbedingungen (BR-CO-25)', ziel: 'rechnung' },
    ]);
    expect((await post(`/api/rechnungen/${k.id}/festschreiben`)).statusCode).toBe(400);
    expect((await ctx.app.inject({ method: 'PUT', url: `/api/rechnungen/${k.id}`, payload: { ...payload, zahlungstext: null } })).statusCode).toBe(200);
    expect((await post(`/api/rechnungen/${k.id}/berechnen`)).json().befunde).toEqual([]);
  });
});
