import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { projektVon } from '../src/dienste/projektZuordnung';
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

  it('Vorlage ändern ohne projektId behält das Projekt', async () => {
    const alpha = await projekt('Alpha', 'AL');
    const v = await json('POST', '/api/vorlagen', { name: 'Gebühr', gegenkonto: '4970', richtung: 'ausgabe', projektId: alpha });
    expect((await json('PUT', `/api/vorlagen/${v.id}`, { name: 'Gebühren', gegenkonto: '4970', richtung: 'ausgabe' })).projektId).toBe(alpha);
    expect((await json('GET', `/api/vorlagen/${v.id}`)).projektId).toBe(alpha);
  });

  it('Vorlage: ein nicht mehr aktives Projekt wird nicht auf die Buchung übernommen', async () => {
    const alpha = await projekt('Alpha', 'AL');
    const v = await json('POST', '/api/vorlagen', { name: 'Gebühr', gegenkonto: '4970', richtung: 'ausgabe', projektId: alpha });
    const buchen = () => json('POST', '/api/buchungen', { art: 'einfach', vorlageId: v.id, datum: '2026-01-10', text: 'Gebühr', richtung: 'ausgabe', bruttoCent: 990, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN' });
    expect((await buchen()).projektId).toBe(alpha);
    await json('PUT', `/api/projekte/${alpha}`, { name: 'Alpha', kuerzel: 'AL', startDatum: '2025-01-01', status: 'beendet' });
    expect((await buchen()).projektId).toBeNull();
  });

  it('Kunde: Standardprojekt, nur aktive Projekte neu wählbar', async () => {
    const alpha = await projekt('Alpha', 'AL');
    expect((await kundeMitStandard(alpha)).standardProjektId).toBe(alpha);
    await json('PUT', `/api/projekte/${alpha}`, { name: 'Alpha', kuerzel: 'AL', startDatum: '2025-01-01', status: 'beendet' });
    expect((await kundeMitStandard(alpha)).standardProjektId).toBe(alpha);
    const beta = await projekt('Beta', 'BE');
    await json('PUT', `/api/projekte/${beta}`, { name: 'Beta', kuerzel: 'BE', startDatum: '2025-01-01', status: 'ruhend' });
    const abgelehnt = await send('PUT', '/api/kunden/1', { ...(await json('GET', '/api/kunden'))[0], standardProjektId: beta });
    expect(abgelehnt.statusCode).toBe(400);
    expect(abgelehnt.body).toContain('Projekt „Beta“ ist nicht aktiv');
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

  it('Altposten übernimmt das Standardprojekt nur, solange es aktiv ist', async () => {
    const alpha = await projekt('Alpha', 'AL');
    await kundeMitStandard(alpha);
    const altposten = (nummer: string) => json('POST', '/api/rechnungen/altposten', {
      kundeId: 1, nummer, rechnungsdatum: '2026-01-05', leistungVon: '2026-01-05', faelligAm: '2026-02-05', buchen: true, saetze: [{ satz: 19, nettoCent: 10_000, steuerCent: 1_900, erloeskonto: '8400' }],
    });
    expect((await altposten('ALT-1')).projektId).toBe(alpha);
    await json('PUT', `/api/projekte/${alpha}`, { name: 'Alpha', kuerzel: 'AL', startDatum: '2025-01-01', status: 'beendet' });
    expect((await altposten('ALT-2')).projektId).toBeNull();
  });

  it('Entwurf übernimmt das Standardprojekt nur, solange es aktiv ist', async () => {
    const alpha = await projekt('Alpha', 'AL');
    await kundeMitStandard(alpha);
    await json('PUT', `/api/projekte/${alpha}`, { name: 'Alpha', kuerzel: 'AL', startDatum: '2025-01-01', status: 'beendet' });
    expect((await entwurf(ctx.app, { positionen: [POS] })).projektId).toBeNull();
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

  it('Entwurf mit projektId null bleibt beim erneuten Speichern ohne projektId allgemein', async () => {
    const alpha = await projekt('Alpha', 'AL');
    await kundeMitStandard(alpha);
    const e = (await entwurf(ctx.app, { positionen: [POS], projektId: null })) as unknown as { id: number; rechnungsdatum: string; leistungVon: string };
    const id = e.id as number;
    const eingabe = { kundeId: 1, betreff: 'Neu', rechnungsdatum: e.rechnungsdatum, leistungVon: e.leistungVon, preisart: 'netto', positionen: [POS] };
    const neu = await json('PUT', `/api/rechnungen/${id}`, eingabe);
    expect(neu.projektId).toBeNull();
  });

  it('Korrektur behält das Projekt der Bezugsrechnung, auch allgemein, und nimmt nicht das Kundenprojekt', async () => {
    const alpha = await projekt('Alpha', 'AL');
    const allgemein = await json('POST', `/api/rechnungen/${(await entwurf(ctx.app, { positionen: [POS], projektId: null })).id}/festschreiben`, {});
    await kundeMitStandard(alpha);
    const k1 = (await json('POST', `/api/rechnungen/${allgemein.id}/korrektur`, {})) as Record<string, string> & { id: number; projektId: number | null };
    expect(k1.projektId).toBeNull();
    const gespeichert = await json('PUT', `/api/rechnungen/${k1.id}`, { kundeId: 1, betreff: k1.betreff, rechnungsdatum: k1.rechnungsdatum, leistungVon: k1.leistungVon, preisart: k1.preisart, positionen: [POS] });
    expect(gespeichert.projektId).toBeNull();
    const mitAlpha = await json('POST', `/api/rechnungen/${(await entwurf(ctx.app, { positionen: [POS] })).id}/festschreiben`, {});
    expect((await json('POST', `/api/rechnungen/${mitAlpha.id}/korrektur`, {})).projektId).toBe(alpha);
  });

  async function bezahlt(art: 'verlust' | 'rest') {
    const alpha = await projekt('Alpha', 'AL');
    await kundeMitStandard(alpha);
    const fest = await json('POST', `/api/rechnungen/${(await entwurf(ctx.app, { positionen: [POS] })).id}/festschreiben`, {});
    const teil = art === 'rest' ? fest.bruttoCent - 400 : 50_000;
    const z = await send('POST', `/api/rechnungen/${fest.id}/zahlungen`, { art: 'erfassen', finanzkonto: '1200', datum: '2026-11-10', betragCent: teil });
    expect(z.statusCode, z.body).toBe(201);
    return { alpha, fest };
  }
  const zuordnung = async (rechnungId: number, art: string) => (await json('GET', `/api/rechnungen/${rechnungId}`)).zuordnungen.find((x: { art: string }) => x.art === art);

  it('Zahlungsbuchung hat kein Projekt', async () => {
    const { fest } = await bezahlt('verlust');
    const z = await zuordnung(fest.id, 'zahlung');
    expect((await json('GET', `/api/buchungen/${z.buchungId}`)).projektId).toBeNull();
  });

  it('Ausbuchung als Rest bekommt das Projekt der Rechnung', async () => {
    const { alpha, fest } = await bezahlt('rest');
    expect((await send('POST', `/api/rechnungen/${fest.id}/ausbuchen`, { art: 'rest', datum: '2026-11-10' })).statusCode).toBeLessThan(300);
    const z = await zuordnung(fest.id, 'ausbuchung');
    expect((await json('GET', `/api/buchungen/${z.buchungId}`)).projektId).toBe(alpha);
  });

  it('Storno der Ausbuchung trägt dasselbe Projekt', async () => {
    const { alpha, fest } = await bezahlt('verlust');
    await send('POST', `/api/rechnungen/${fest.id}/ausbuchen`, { art: 'verlust', datum: '2026-11-10', begruendung: 'Insolvenz' });
    const z = await zuordnung(fest.id, 'ausbuchung');
    // Über die Oberfläche nicht erreichbar (Rechnungsbuchung); der Dienst stornt mit rechnungsdienst.
    const storno = new Buchungen(ctx.db, new Geschaeftsjahre(ctx.db)).stornieren(z.buchungId, '2026-11-11', 'Test', { rechnungsdienst: true });
    expect(storno.stornoFuerId).toBe(z.buchungId);
    expect(projektVon(ctx.db, storno.id)).toBe(alpha);
  });
});
