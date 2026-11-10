import type { FastifyInstance } from 'fastify';
import type { ProjektDetail, ProjektVergleich } from '@buchhaltung/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/connect';
import { buche, json, projektApp, szenario } from './projektHelfer';

let app: FastifyInstance;
let db: Db;
beforeEach(async () => { ({ app, db } = await projektApp()); });
afterEach(async () => app.close());

const vergleich = (jahr: number, modus = 'jahr') => json<ProjektVergleich>(app, 'GET', `/api/projekte/auswertung?jahr=${jahr}&modus=${modus}`);

describe('Vergleich je Jahr', () => {
  it('legt die Gemeinkosten nach Umsatz um und stimmt mit der GuV überein', async () => {
    const { alpha, beta } = await szenario(app);
    const v = await vergleich(2026);
    expect(v).toMatchObject({ jahr: 2026, modus: 'jahr', startjahr: 2025, vorlaeufig: true, nichtVerteiltCent: 0, ertragsteuerCent: -500, jahresergebnisCent: 33_500 });
    expect(v.projekte.find((p) => p.projektId === alpha)).toMatchObject({
      umsatzCent: 10_000, direkteKostenCent: 1_000, deckungsbeitragCent: 9_000, schluessel: 0.25, umlageAnteil: 0.25, umlageCent: -1_250, ergebnisCent: 7_750, margeProzent: 77.5,
    });
    expect(v.projekte.find((p) => p.projektId === beta)).toMatchObject({ umsatzCent: 30_000, umlageCent: -3_750, ergebnisCent: 26_250, margeProzent: 87.5 });
    expect(v.hinweise).toEqual([{ art: 'vorlaeufig', jahr: 2026 }]);
    const guv = await json<{ jahresergebnisCent: number }>(app, 'GET', '/api/auswertungen/guv?jahr=2026');
    expect(guv.jahresergebnisCent).toBe(33_500);
  });

  it('Umsatz ohne Projekt mindert die Gemeinkosten und erzeugt einen Hinweis', async () => {
    await szenario(app);
    await buche(app, { datum: '2026-06-01', gegenkonto: '8400', richtung: 'einnahme', bruttoCent: 1_190, steuerschluessel: 'UST19', text: 'Erlös ohne Projekt' });
    const v = await vergleich(2026);
    expect(v.hinweise).toContainEqual({ art: 'umsatz_ohne_projekt', jahr: 2026, cent: 1_000 });
    expect(v.projekte.map((p) => p.umlageCent)).toEqual([-1_000, -3_000]);
    expect(v.jahresergebnisCent).toBe(34_500);
  });

  it('vor dem Startjahr wird nichts verteilt', async () => {
    await szenario(app);
    await json(app, 'PUT', '/api/einstellungen/projekte', { umlageStartjahr: 2027 });
    const v = await vergleich(2026);
    expect(v.nichtVerteiltCent).toBe(-5_000);
    expect(v.projekte.every((p) => p.umlageCent === 0 && p.schluessel === null)).toBe(true);
  });

  it('ohne Umsatz keine Marge', async () => {
    await szenario(app);
    const gamma = (await json<{ id: number }>(app, 'POST', '/api/projekte', { name: 'Gamma', kuerzel: 'GA', ton: 3, startDatum: '2026-01-01' })).id;
    await buche(app, { datum: '2026-07-01', gegenkonto: '4950', richtung: 'ausgabe', bruttoCent: 700, projektId: gamma, text: 'Beratung Gamma' });
    const g = (await vergleich(2026)).projekte.find((p) => p.projektId === gamma);
    expect(g).toMatchObject({ umsatzCent: 0, ergebnisCent: -700, margeProzent: null, schluessel: 0 });
  });
});

describe('Kumuliert', () => {
  it('jedes Jahr mit eigenem Schlüssel, Anteil informativ', async () => {
    const { alpha } = await szenario(app);
    await buche(app, { datum: '2025-09-01', gegenkonto: '8400', richtung: 'einnahme', bruttoCent: 11_900, steuerschluessel: 'UST19', projektId: alpha });
    await buche(app, { datum: '2025-10-01', gegenkonto: '4950', richtung: 'ausgabe', bruttoCent: 2_000, text: 'Beratung' });
    const v = await vergleich(2026, 'kumuliert');
    const a = v.projekte.find((p) => p.projektId === alpha)!;
    expect(a).toMatchObject({ umsatzCent: 20_000, umlageCent: -3_250, schluessel: null, vorjahr: { umsatzCent: 10_000, ergebnisCent: 8_000 } });
    expect(a.umlageAnteil).toBeCloseTo(3_250 / 7_000, 6);
    expect(v.jahresergebnisCent).toBe(33_500 + 8_000);
  });

  it('beginnt mit dem Startjahr; ohne Vorjahr im Zeitraum kein Vorjahreswert', async () => {
    const { alpha } = await szenario(app);
    await buche(app, { datum: '2025-09-01', gegenkonto: '8400', richtung: 'einnahme', bruttoCent: 11_900, steuerschluessel: 'UST19', projektId: alpha });
    await json(app, 'PUT', '/api/einstellungen/projekte', { umlageStartjahr: 2026 });
    const v = await vergleich(2026, 'kumuliert');
    expect(v.projekte.every((p) => p.vorjahr === null)).toBe(true);
    expect(v.projekte.find((p) => p.projektId === alpha)).toMatchObject({ umsatzCent: 10_000, ergebnisCent: 7_750 });
    expect(v.jahresergebnisCent).toBe(33_500);
  });
});

describe('AfA', () => {
  it('zeigt die Anlagen des Projekts und meldet gebuchte AfA, die vom Soll abweicht', async () => {
    const { alpha } = await szenario(app);
    await buche(app, { datum: '2025-02-01', gegenkonto: '8400', richtung: 'einnahme', bruttoCent: 119_000, steuerschluessel: 'UST19', projektId: alpha });
    await buche(app, { datum: '2025-03-05', gegenkonto: '0490', richtung: 'ausgabe', bruttoCent: 142_800, steuerschluessel: 'VST19', text: 'Notebook' });
    const anlage = await json<{ id: number }>(app, 'POST', '/api/anlagen', { bezeichnung: 'Notebook', konto: '0490', afaKonto: '4830', anschaffungDatum: '2025-03-05', anschaffungCent: 120_000, nutzungsdauerMonate: 36, methode: 'linear' });
    await json(app, 'PUT', `/api/anlagen/${anlage.id}/projekt`, { projektId: alpha });
    const [afa] = await json<{ id: number }[]>(app, 'POST', '/api/geschaeftsjahre/2025/abschluss/afa', {});

    const d = await json<ProjektDetail>(app, 'GET', `/api/projekte/${alpha}/auswertung?jahr=2025&modus=jahr`);
    expect(d.anlagen).toEqual([expect.objectContaining({ anlageId: anlage.id, afaJahrCent: 33_333, buchwertEndeCent: 86_667 })]);
    expect(d.hinweise.filter((h) => h.art === 'afa_abweichung')).toEqual([]);

    db.prepare('DELETE FROM buchung_projekt WHERE buchung_id = ?').run(afa!.id);
    const v = await vergleich(2025);
    expect(v.hinweise).toContainEqual({ art: 'afa_abweichung', jahr: 2025, projektId: alpha, gebuchtCent: 0, sollCent: 33_333 });
    expect(v.nichtVerteiltCent).toBe(0);
    expect(v.projekte.reduce((s, p) => s + p.ergebnisCent, 0) + v.ertragsteuerCent).toBe(v.jahresergebnisCent);
  });
});

describe('Detail', () => {
  it('liefert Kennzahlen, Monate, Kategorien mit Umlage und Hinweise', async () => {
    const { alpha } = await szenario(app);
    const d = await json<ProjektDetail>(app, 'GET', `/api/projekte/${alpha}/auswertung?jahr=2026&modus=jahr`);
    expect(d.jahrZeile.ergebnisCent).toBe(7_750);
    expect(d.monate).toHaveLength(12);
    expect(d.monate[1]).toMatchObject({ monat: '2026-02', einnahmenCent: 10_000, ausgabenCent: 1_000, umlageCent: 0 });
    expect(d.monate.reduce((s, m) => s + m.umlageCent, 0)).toBe(-1_250);
    expect(d.monate[11]!.kumuliertCent).toBe(7_750);
    expect(d.kategorien.find((k) => k.kategorie === 'beitraege')).toMatchObject({ direktCent: 0, umlageCent: -1_000 });
    expect(d.kategorien.find((k) => k.kategorie === 'bank')).toMatchObject({ direktCent: -1_000, umlageCent: -250 });
    expect(d.kategorien.find((k) => k.kategorie === 'umsatz')).toMatchObject({ direktCent: 10_000, anteilUmsatz: 1 });
    expect(d.anlagen).toEqual([]);
    expect(d.hinweise).toEqual([{ art: 'vorlaeufig', jahr: 2026 }]);
  });

  it('kumuliert beginnt mit dem Startmonat des Projekts', async () => {
    const { beta } = await szenario(app);
    const d = await json<ProjektDetail>(app, 'GET', `/api/projekte/${beta}/auswertung?jahr=2026&modus=kumuliert`);
    expect(d.monate[0]!.monat).toBe('2026-03');
    expect(d.monate.at(-1)!.monat).toBe('2026-12');
    expect(d.monate.at(-1)!.kumuliertCent).toBe(d.kumuliertZeile.ergebnisCent);
    const imJahr = await json<ProjektDetail>(app, 'GET', `/api/projekte/${beta}/auswertung?jahr=2026&modus=jahr`);
    expect(imJahr.monate.map((m) => m.monat)[0]).toBe('2026-01');
    expect(imJahr.monate).toHaveLength(12);
  });

  it('kumuliert: Jahre vor dem Startjahr fehlen, die Monatsreihe endet beim kumulierten Ergebnis', async () => {
    const { alpha } = await szenario(app);
    await buche(app, { datum: '2025-09-01', gegenkonto: '8400', richtung: 'einnahme', bruttoCent: 11_900, steuerschluessel: 'UST19', projektId: alpha });
    await buche(app, { datum: '2025-10-01', gegenkonto: '4950', richtung: 'ausgabe', bruttoCent: 2_000, projektId: alpha, text: 'Beratung' });
    await json(app, 'PUT', '/api/einstellungen/projekte', { umlageStartjahr: 2026 });
    const d = await json<ProjektDetail>(app, 'GET', `/api/projekte/${alpha}/auswertung?jahr=2026&modus=kumuliert`);
    expect(d.monate.some((m) => m.monat.startsWith('2025-'))).toBe(false);
    expect(d.monate[0]!.monat).toBe('2026-01');
    expect(d.kumuliertZeile.ergebnisCent).toBe(7_750);
    expect(d.monate.at(-1)!.kumuliertCent).toBe(d.kumuliertZeile.ergebnisCent);
  });

  it('kumuliert: Umlage aus Monaten vor dem Projektstart steht im ersten Monat', async () => {
    const { beta } = await szenario(app);
    await buche(app, { datum: '2026-01-15', gegenkonto: '4380', richtung: 'ausgabe', bruttoCent: 1_000, text: 'Beitrag Januar' });
    const d = await json<ProjektDetail>(app, 'GET', `/api/projekte/${beta}/auswertung?jahr=2026&modus=kumuliert`);
    expect(d.monate[0]).toMatchObject({ monat: '2026-03', einnahmenCent: 30_000, umlageCent: -750, ergebnisCent: 29_250, kumuliertCent: 29_250 });
    expect(d.kumuliertZeile).toMatchObject({ umlageCent: -4_500, ergebnisCent: 25_500 });
    expect(d.monate.reduce((s, m) => s + m.umlageCent, 0)).toBe(d.kumuliertZeile.umlageCent);
    expect(d.monate.reduce((s, m) => s + m.ergebnisCent, 0)).toBe(d.kumuliertZeile.ergebnisCent);
    expect(d.monate.at(-1)!.kumuliertCent).toBe(d.kumuliertZeile.ergebnisCent);
  });
});
