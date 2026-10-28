import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { testDb } from './helfer';

describe('SKR03-Übernahme', () => {
  it('sucht, markiert vorhandene Konten und legt neue an', async () => {
    const app = buildApp({ db: testDb() });
    const treffer = (await app.inject({ method: 'GET', url: '/api/skr03?suche=4930' })).json();
    expect(treffer[0]).toMatchObject({ nummer: '4930', angelegt: false, typVorschlag: 'aufwand' });
    expect((await app.inject({ method: 'GET', url: '/api/skr03?suche=Bank' })).json().find((k: { nummer: string }) => k.nummer === '1200')).toMatchObject({ angelegt: true });
    const neu = await app.inject({ method: 'POST', url: '/api/skr03/4930' });
    expect(neu.statusCode).toBe(201);
    expect(neu.json()).toMatchObject({ nummer: '4930', typ: 'aufwand', aktiv: true, taxonomiePosition: 'is.netIncome.regular.operatingTC.otherCost.miscellaneous' });
    expect((await app.inject({ method: 'POST', url: '/api/skr03/4930' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/skr03/0000' })).statusCode).toBe(404);
    await app.close();
  });
});
