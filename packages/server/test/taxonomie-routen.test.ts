import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { testDb } from './helfer';

describe('Taxonomie', () => {
  it('sucht Positionen und setzt Vorschläge beim Seed', async () => {
    const db = testDb();
    const app = buildApp({ db });
    const res = await app.inject({ method: 'GET', url: '/api/taxonomie/6.9?suche=Kasse' });
    expect(res.statusCode).toBe(200);
    expect(res.json().some((p: { name: string }) => p.name === 'bs.ass.currAss.cashEquiv.cash')).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/api/taxonomie/5.0?suche=x' })).statusCode).toBe(400);
    expect(db.prepare("SELECT taxonomie_position AS p FROM konto WHERE nummer = '1200'").get()).toEqual({ p: 'bs.ass.currAss.cashEquiv.bank' });
    expect(db.prepare("SELECT taxonomie_position AS p FROM konto WHERE nummer = '9990'").get()).toEqual({ p: null });
    await app.close();
  });

  it('liefert die Bezeichnungen aller Positionen einer Version', async () => {
    const app = buildApp({ db: testDb() });
    const res = await app.inject({ method: 'GET', url: '/api/taxonomie/6.9/bezeichnungen' });
    expect(res.statusCode).toBe(200);
    const karte = res.json() as Record<string, string>;
    expect(typeof karte['bs.ass.currAss.cashEquiv.bank']).toBe('string');
    expect(karte['bs.ass.currAss.cashEquiv.bank']!.length).toBeGreaterThan(0);
    expect((await app.inject({ method: 'GET', url: '/api/taxonomie/5.0/bezeichnungen' })).statusCode).toBe(400);
    await app.close();
  });
});
