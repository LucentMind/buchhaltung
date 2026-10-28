import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { DEMO_JETZT, erzeugeDemo } from '../src/demo/demodaten';
import { bilanz } from '../src/dienste/auswertungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { leseKlaerung } from '../src/dienste/klaerung';
import { leseStammdaten } from '../src/dienste/stammdaten';
import { testDb } from './helfer';

let db: Db;
let ordner: string;
let anzahl: number;

beforeAll(async () => {
  db = testDb();
  ordner = mkdtempSync(join(tmpdir(), 'demo-'));
  for (const unter of ['belege', 'exports']) mkdirSync(join(ordner, unter), { recursive: true });
  const app = buildApp({ db, datenOrdner: ordner, jetzt: () => DEMO_JETZT });
  await app.ready();
  anzahl = (await erzeugeDemo(app, db)).buchungen;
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
    expect(db.prepare('SELECT COUNT(*) AS n FROM beleg').get()).toEqual({ n: 3 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM bankimport_profil').get()).toEqual({ n: 1 });
    expect(leseKlaerung(db, 'offen')).toHaveLength(1);
  });
});
