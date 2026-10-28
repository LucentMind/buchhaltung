import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { fristenUebersicht } from '../src/dienste/fristen';
import { testDb } from './helfer';

let app: FastifyInstance;
let db: Db;
beforeEach(async () => {
  db = testDb();
  app = buildApp({ db, jetzt: () => Date.UTC(2026, 9, 27) });
  await app.ready();
  for (const j of [2023, 2024, 2025]) db.prepare('INSERT INTO geschaeftsjahr (jahr) VALUES (?)').run(j);
  const gj2023 = (db.prepare('SELECT id FROM geschaeftsjahr WHERE jahr = 2023').get() as { id: number }).id;
  db.prepare("INSERT INTO aenderungsprotokoll (zeitpunkt, geschaeftsjahr_id, aktion) VALUES ('2026-01-01T00:00:00Z', ?, 'migriert')").run(gj2023);
});
afterEach(async () => {
  await app.close();
});

describe('Fristen', () => {
  it('listet Nicht-Archivjahre bis zum laufenden Jahr und markiert Überfälliges', () => {
    const f = fristenUebersicht(db, '2026-10-27');
    expect([...new Set(f.map((x) => x.jahr))]).toEqual([2024, 2025, 2026]);
    expect(f.find((x) => x.jahr === 2025 && x.art === 'ust')).toMatchObject({ faelligAm: '2026-07-31', ueberfaellig: true, erledigtAm: null });
    expect(f.find((x) => x.jahr === 2025 && x.art === 'offenlegung')).toMatchObject({ faelligAm: '2026-12-31', ueberfaellig: false });
  });

  it('setzt und löscht den Erledigt-Status', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/fristen/2025/ust', payload: { erledigtAm: '2026-07-20', notiz: 'über ELSTER' } });
    expect(res.statusCode).toBe(204);
    let f = (await app.inject({ method: 'GET', url: '/api/fristen' })).json();
    expect(f.find((x: { jahr: number; art: string }) => x.jahr === 2025 && x.art === 'ust')).toMatchObject({ erledigtAm: '2026-07-20', notiz: 'über ELSTER', ueberfaellig: false });
    await app.inject({ method: 'PUT', url: '/api/fristen/2025/ust', payload: { erledigtAm: null, notiz: '' } });
    f = (await app.inject({ method: 'GET', url: '/api/fristen' })).json();
    expect(f.find((x: { jahr: number; art: string }) => x.jahr === 2025 && x.art === 'ust').erledigtAm).toBeNull();
    expect((await app.inject({ method: 'PUT', url: '/api/fristen/2025/lohn', payload: { erledigtAm: null, notiz: '' } })).statusCode).toBe(400);
  });

  it('nennt den E-Bilanz-Export als Hinweis', () => {
    db.prepare("UPDATE geschaeftsjahr SET ebilanz_exportiert_am = '2026-05-01T10:00:00.000Z' WHERE jahr = 2025").run();
    expect(fristenUebersicht(db, '2026-10-27').find((x) => x.jahr === 2025 && x.art === 'ebilanz')?.hinweis).toMatch(/01\.05\.2026/);
  });
});

describe('Fristen: Kalendertag in Europe/Berlin', () => {
  it('rechnet „heute“ nach Berliner Zeit, nicht nach UTC', async () => {
    // 31.07.2026 22:30 UTC ist in Berlin (MESZ) bereits der 01.08.2026: die USt-Frist 2025 (31.07.) ist überfällig.
    const spaet = buildApp({ db, jetzt: () => Date.UTC(2026, 6, 31, 22, 30) });
    await spaet.ready();
    const f = (await spaet.inject({ method: 'GET', url: '/api/fristen' })).json() as { jahr: number; art: string; ueberfaellig: boolean }[];
    expect(f.find((x) => x.jahr === 2025 && x.art === 'ust')?.ueberfaellig).toBe(true);
    // Eine halbe Stunde früher ist es auch in Berlin noch der 31.07.
    const frueh = buildApp({ db, jetzt: () => Date.UTC(2026, 6, 31, 21, 30) });
    await frueh.ready();
    const g = (await frueh.inject({ method: 'GET', url: '/api/fristen' })).json() as { jahr: number; art: string; ueberfaellig: boolean }[];
    expect(g.find((x) => x.jahr === 2025 && x.art === 'ust')?.ueberfaellig).toBe(false);
    await spaet.close();
    await frueh.close();
  });
});
