import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ProjektVergleich } from '@buchhaltung/shared';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { DEMO_JETZT, erzeugeDemo } from '../src/demo/demodaten';
import { bilanz, guv } from '../src/dienste/auswertungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { leseKlaerung } from '../src/dienste/klaerung';
import { offenJeSatz, RECHNUNG_SELECT, type RechnungRow } from '../src/dienste/rechnung/lesen';
import { offenePosten as offenePosten2026 } from '../src/dienste/rechnung/offenePosten';
import { saldoBis } from '../src/dienste/salden';
import { leseStammdaten } from '../src/dienste/stammdaten';
import { testDb } from './helfer';

let db: Db;
let ordner: string;
let anzahl: number;
let projekte: { j2025: ProjektVergleich; j2026: ProjektVergleich; kumuliert: ProjektVergleich };
let pruefungen: { code: string; grad: string }[];
let rechnungen: { nummer: string; zahlstatus: string; mahnstufe: number; kundeName: string }[];
let offenePosten: { nummer: string | null; offenCent: number; mahnstufe: number; ueberfaelligTage: number }[];

beforeAll(async () => {
  db = testDb();
  ordner = mkdtempSync(join(tmpdir(), 'demo-'));
  for (const unter of ['belege', 'exports']) mkdirSync(join(ordner, unter), { recursive: true });
  const app = buildApp({ db, datenOrdner: ordner, jetzt: () => DEMO_JETZT });
  await app.ready();
  anzahl = (await erzeugeDemo(app, db)).buchungen;
  pruefungen = (await app.inject({ method: 'GET', url: '/api/pruefungen?jahr=2026' })).json();
  rechnungen = (await app.inject({ method: 'GET', url: '/api/rechnungen' })).json();
  offenePosten = (await app.inject({ method: 'GET', url: '/api/offene-posten' })).json();
  projekte = {
    j2025: (await app.inject({ method: 'GET', url: '/api/projekte/auswertung?jahr=2025' })).json(),
    j2026: (await app.inject({ method: 'GET', url: '/api/projekte/auswertung?jahr=2026' })).json(),
    kumuliert: (await app.inject({ method: 'GET', url: '/api/projekte/auswertung?jahr=2026&modus=kumuliert' })).json(),
  };
  await app.close();
}, 60_000);
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

describe('Demo-Datensatz', () => {
  it('legt die Muster GmbH mit drei Jahren an, 2024 und 2025 abgeschlossen', () => {
    expect(leseStammdaten(db)).toMatchObject({ firma: 'Muster GmbH', bundesland: 'BY', steuernummer: '181/815/08155' });
    expect(new Geschaeftsjahre(db).alle().map((j) => [j.jahr, j.status])).toEqual([[2024, 'abgeschlossen'], [2025, 'abgeschlossen'], [2026, 'offen']]);
    expect(anzahl).toBeGreaterThanOrEqual(40);
  });
  it('hat aufgehende Bilanzen', () => {
    for (const jahr of [2024, 2025, 2026]) expect([jahr, bilanz(db, jahr).differenzCent]).toEqual([jahr, 0]);
  });
  it('enthält Anlage, Belege, Bank-Import-Profil und eine offene Klärung', () => {
    expect(db.prepare('SELECT COUNT(*) AS n FROM anlage').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM beleg').get()).toEqual({ n: 7 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM bankimport_profil').get()).toEqual({ n: 1 });
    expect(leseKlaerung(db, 'offen')).toHaveLength(1);
  });
  it('enthält zwei Kunden, drei Artikel und drei Rechnungen: bezahlt, offen, überfällig mit Mahnung', () => {
    expect(db.prepare('SELECT COUNT(*) AS n FROM kunde').get()).toEqual({ n: 2 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM artikel').get()).toEqual({ n: 3 });
    expect(rechnungen.map((r) => [r.nummer, r.zahlstatus, r.mahnstufe])).toEqual([['R-00003', 'offen', 0], ['R-00002', 'bezahlt', 0], ['R-00001', 'offen', 1]]);
    expect(offenePosten.map((p) => [p.nummer, p.mahnstufe, p.ueberfaelligTage > 0])).toEqual([['R-00001', 1, true], ['R-00003', 0, false]]);
  });
  it('bucht Forderungen 1400 und nicht fällige Umsatzsteuer 1766/1761 passend zu den offenen Rechnungen', () => {
    const stichtag = '2026-12-31';
    const posten = offenePosten2026(db, { stichtag });
    expect(posten.length).toBeGreaterThan(0);
    expect(saldoBis(db, '1400', stichtag)).toBe(posten.reduce((s, p) => s + p.offenCent, 0));
    const rows = db.prepare(`${RECHNUNG_SELECT} WHERE r.status <> 'entwurf' AND r.versteuerung = 'ist'`).all() as RechnungRow[];
    const offeneSteuer = (satz: number) => rows.reduce((s, r) => s + offenJeSatz(db, r, stichtag).filter((a) => a.satz === satz).reduce((x, a) => x + a.steuerCent, 0), 0);
    expect(offeneSteuer(19)).toBeGreaterThan(0);
    expect(-saldoBis(db, '1766', stichtag)).toBe(offeneSteuer(19));
    expect(-saldoBis(db, '1761', stichtag)).toBe(offeneSteuer(7));
  });
  it('hat zwei Beispielprojekte; die Projektrechnung stimmt mit der GuV überein, auch im abgeschlossenen Jahr', () => {
    expect(projekte.j2025.projekte.map((p) => p.name)).toEqual(['Beratung', 'Workshops']);
    expect(projekte.j2025.projekte.every((p) => p.umsatzCent > 0 && p.umlageCent < 0)).toBe(true);
    expect(projekte.j2025).toMatchObject({ vorlaeufig: false, nichtVerteiltCent: 0, jahresergebnisCent: guv(db, 2025).jahresergebnisCent });
    expect(projekte.j2026.jahresergebnisCent).toBe(guv(db, 2026).jahresergebnisCent);
    expect(projekte.j2026.hinweise.map((h) => h.art)).toEqual(expect.arrayContaining(['umsatz_ohne_projekt', 'vorlaeufig']));
    expect(projekte.kumuliert.jahresergebnisCent).toBe([2024, 2025, 2026].reduce((s, j) => s + guv(db, j).jahresergebnisCent, 0));
  });
  it('meldet für das laufende Jahr keine Fehler, keine Entwürfe und keine Abweichung der offenen Posten', () => {
    expect(pruefungen.filter((p) => p.grad === 'fehler' && p.code !== 'SCHRITT_OFFEN')).toEqual([]);
    expect(pruefungen.map((p) => p.code)).not.toContain('RECHNUNG_ENTWURF');
    expect(pruefungen.map((p) => p.code)).not.toContain('OFFENE_POSTEN_ABWEICHUNG');
    expect(pruefungen.map((p) => p.code)).not.toContain('UST_NICHT_FAELLIG_ABWEICHUNG');
    expect(pruefungen.filter((p) => p.code === 'BELEG_FEHLT')).toHaveLength(1);
  });
});
