import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { schreibeKlaerung } from '../src/dienste/klaerung';
import { testDb } from './helfer';

let app: FastifyInstance;
let db: Db;
beforeEach(async () => {
  db = testDb();
  app = buildApp({ db, jetzt: () => Date.UTC(2026, 0, 15) });
  await app.ready();
});
afterEach(async () => {
  await app.close();
});

const bankgebuehr = (datum: string) => ({
  art: 'einfach', vorlageId: null, datum, text: 'Bankgebühren', richtung: 'ausgabe', bruttoCent: 3490, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN',
});

async function buche(datum: string) {
  const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: bankgebuehr(datum) });
  expect(res.statusCode).toBe(201);
  return res.json();
}

describe('API Buchungen', () => {
  it('legt an, listet, ändert, löscht', async () => {
    const b = await buche('2025-01-31');
    expect(b.belegnummer).toBe('2025-01-001');

    const liste = await app.inject({ method: 'GET', url: '/api/buchungen?jahr=2025' });
    expect(liste.json()).toHaveLength(1);

    const geaendert = await app.inject({ method: 'PUT', url: `/api/buchungen/${b.id}`, payload: { ...bankgebuehr('2025-01-31'), bruttoCent: 2990 } });
    expect(geaendert.statusCode).toBe(200);
    expect(geaendert.json().zeilen[0].betragCent).toBe(2990);

    const vorschlag = await app.inject({ method: 'GET', url: '/api/buchungen/belegnummer-vorschlag?datum=2025-01-05' });
    expect(vorschlag.json()).toEqual({ belegnummer: '2025-01-002' });

    const geloescht = await app.inject({ method: 'DELETE', url: `/api/buchungen/${b.id}` });
    expect(geloescht.statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/api/buchungen/${b.id}` })).statusCode).toBe(404);
  });

  it('meldet Validierungsfehler feldgenau', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: { ...bankgebuehr('2025-02-30'), bruttoCent: 1.5 } });
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.fehler.code).toBe('VALIDIERUNG');
    expect(Object.keys(body.fehler.details.fieldErrors)).toEqual(expect.arrayContaining(['datum', 'bruttoCent']));
  });

  it('storniert', async () => {
    const b = await buche('2025-03-31');
    const s = await app.inject({ method: 'POST', url: `/api/buchungen/${b.id}/storno` });
    expect(s.statusCode).toBe(201);
    expect(s.json().stornoFuerId).toBe(b.id);
  });
});

describe('API leere und kaputte JSON-Bodies', () => {
  const json = { 'content-type': 'application/json' };

  it('DELETE mit JSON-Content-Type ohne Body liefert 204', async () => {
    const b = await buche('2025-01-31');
    const res = await app.inject({ method: 'DELETE', url: `/api/buchungen/${b.id}`, headers: json });
    expect(res.statusCode).toBe(204);
  });

  it('POST storno mit JSON-Content-Type ohne Body liefert 201', async () => {
    const b = await buche('2025-03-31');
    const res = await app.inject({ method: 'POST', url: `/api/buchungen/${b.id}/storno`, headers: json });
    expect(res.statusCode).toBe(201);
  });

  it('kaputtes JSON liefert 400 ANFRAGE', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/buchungen', headers: json, payload: '{not json' });
    expect(res.statusCode).toBe(400);
    expect(res.json().fehler.code).toBe('ANFRAGE');
  });
});

describe('API Klärung', () => {
  it('listet, zählt im Dashboard und erledigt', async () => {
    const id = schreibeKlaerung(db, {
      quelle: 'migration', quelleReferenz: 'Zeile 1', datum: '2025-02-28', betragCent: 3490, text: 'Bankgebühren',
      vorschlagKonto: '4970', vorschlagGegenkonto: '1200', vorschlagSteuerschluessel: 'KEIN', hinweis: 'Test',
    });
    const offen = await app.inject({ method: 'GET', url: '/api/klaerung?status=offen' });
    expect(offen.json()).toHaveLength(1);
    expect(offen.json()[0]).toMatchObject({ text: 'Bankgebühren', vorschlagKonto: '4970' });

    const dash = await app.inject({ method: 'GET', url: '/api/dashboard?jahr=2025' });
    expect(dash.json().offeneKlaerungen).toBe(1);

    const erledigt = await app.inject({ method: 'PUT', url: `/api/klaerung/${id}/erledigt` });
    expect(erledigt.statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/api/klaerung?status=offen' })).json()).toEqual([]);

    expect((await app.inject({ method: 'PUT', url: '/api/klaerung/999/erledigt' })).statusCode).toBe(404);
  });
});

describe('API Geschäftsjahre und Sperre', () => {
  it('abschließen liefert 423 beim Schreiben, entsperren öffnet wieder', async () => {
    await buche('2024-12-31');
    for (const schritt of ['ergebnis', 'verwendung']) {
      expect((await app.inject({ method: 'POST', url: `/api/geschaeftsjahre/2024/abschluss/${schritt}`, payload: {} })).statusCode).toBe(201);
    }
    const ab = await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2024/abschliessen' });
    expect(ab.json().status).toBe('abgeschlossen');

    const gesperrt = await app.inject({ method: 'POST', url: '/api/buchungen', payload: bankgebuehr('2024-11-30') });
    expect(gesperrt.statusCode).toBe(423);
    expect(gesperrt.json().fehler).toMatchObject({ code: 'JAHR_GESPERRT', details: { jahr: 2024, folgejahre: [2025] } });

    const falsch = await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2024/entsperren', payload: { begruendung: 'Nachbuchung', bestaetigung: 2023 } });
    expect(falsch.statusCode).toBe(400);

    const ok = await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2024/entsperren', payload: { begruendung: 'Nachbuchung Kontoauszug', bestaetigung: 2024 } });
    expect(ok.json().status).toBe('geaendert_nach_abschluss');
    expect((await app.inject({ method: 'POST', url: '/api/buchungen', payload: bankgebuehr('2024-11-30') })).statusCode).toBe(201);

    const protokoll = await app.inject({ method: 'GET', url: '/api/protokoll?jahr=2024' });
    expect(protokoll.json().map((p: { aktion: string }) => p.aktion)).toEqual(['erstellt', 'jahr_entsperrt', 'jahr_abgeschlossen']);
  });

  it('legt Jahre an und listet', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/geschaeftsjahre', payload: { jahr: 2026 } });
    expect(res.statusCode).toBe(201);
    const liste = await app.inject({ method: 'GET', url: '/api/geschaeftsjahre' });
    expect(liste.json().map((j: { jahr: number }) => j.jahr)).toEqual([2026]);
  });
});

describe('API Konten, Auswertungen, Dashboard', () => {
  it('Konten anlegen und ändern', async () => {
    const neu = await app.inject({ method: 'POST', url: '/api/konten', payload: { nummer: '4200', name: 'Raumkosten', typ: 'aufwand' } });
    expect(neu.statusCode).toBe(201);
    const doppelt = await app.inject({ method: 'POST', url: '/api/konten', payload: { nummer: '4200', name: 'Raumkosten', typ: 'aufwand' } });
    expect(doppelt.statusCode).toBe(409);
    expect(doppelt.json().fehler.code).toBe('KONFLIKT');
    const geaendert = await app.inject({ method: 'PUT', url: '/api/konten/4200', payload: { nummer: '4200', name: 'Miete', typ: 'aufwand', aktiv: false } });
    expect(geaendert.json()).toMatchObject({ name: 'Miete', aktiv: false });
    const aktive = await app.inject({ method: 'GET', url: '/api/konten?aktiv=1' });
    expect(aktive.json().some((k: { nummer: string }) => k.nummer === '4200')).toBe(false);
  });

  it('Auswertungen und Dashboard liefern Zahlen', async () => {
    await buche('2025-01-31');
    const sl = await app.inject({ method: 'GET', url: '/api/auswertungen/saldenliste?jahr=2025' });
    expect(sl.json().find((z: { konto: string }) => z.konto === '1200')).toMatchObject({ habenCent: 3490, saldoCent: -3490 });
    const kb = await app.inject({ method: 'GET', url: '/api/auswertungen/kontenblatt?jahr=2025&konto=4970' });
    expect(kb.json().schlussCent).toBe(3490);
    const journal = await app.inject({ method: 'GET', url: '/api/auswertungen/journal?jahr=2025' });
    expect(journal.json()).toHaveLength(1);
    const dash = await app.inject({ method: 'GET', url: '/api/dashboard?jahr=2025' });
    expect(dash.json()).toMatchObject({ jahr: 2025, ergebnisCent: -3490, offeneKlaerungen: 0 });
    expect(dash.json().kontostaende[0]).toEqual({ konto: '1200', name: 'Bank', saldoCent: -3490 });
    expect((await app.inject({ method: 'GET', url: '/api/auswertungen/saldenliste' })).statusCode).toBe(400);
  });

  it('Dashboard zählt nur laufende Fehler, Abschlussfehler getrennt', async () => {
    await buche('2025-02-28');
    const d = (await app.inject({ method: 'GET', url: '/api/dashboard?jahr=2025' })).json();
    expect(d.pruefungen).toEqual({ fehler: 0, hinweise: expect.any(Number) });
    expect(d.abschlussFehler).toBeGreaterThanOrEqual(2); // Ergebnis und Verwendung sind im laufenden Jahr offen
  });

  it('unbekannte API-Route liefert 404 im Fehlerformat', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/gibtsnicht' });
    expect(res.statusCode).toBe(404);
    expect(res.json().fehler.code).toBe('NICHT_GEFUNDEN');
  });

  it('/apifoo ist kein API-Pfad und liefert ohne Oberfläche 404 NICHT_GEFUNDEN', async () => {
    const api = await app.inject({ method: 'GET', url: '/api/apifoo' });
    expect(api.statusCode).toBe(404);
    expect(api.json().fehler.code).toBe('NICHT_GEFUNDEN');
    const web = await app.inject({ method: 'GET', url: '/apifoo' });
    expect(web.statusCode).toBe(404);
    expect(web.json().fehler.code).toBe('NICHT_GEFUNDEN');
    expect(web.json().fehler.nachricht).toContain('Oberfläche');
  });
});

describe('API Cross-Site-Schutz', () => {
  it('lehnt POST mit fremdem Origin ab', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: bankgebuehr('2025-01-31'), headers: { origin: 'http://evil.example' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().fehler.code).toBe('ORIGIN');
    expect((await app.inject({ method: 'GET', url: '/api/buchungen?jahr=2025' })).json()).toHaveLength(0);
  });

  it('lehnt Sec-Fetch-Site cross-site ab', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: bankgebuehr('2025-01-31'), headers: { 'sec-fetch-site': 'cross-site' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().fehler.code).toBe('ORIGIN');
  });

  it('lässt den Vite-Dev-Origin zu', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: bankgebuehr('2025-01-31'), headers: { origin: 'http://localhost:5173' } });
    expect(res.statusCode).toBe(201);
  });

  it('lehnt fremde Host-Header ab', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/buchungen?jahr=2025', headers: { host: 'evil.example' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().fehler.code).toBe('HOST');
  });

  it('erlaubt die Origins des konfigurierten Ports und Web-Ports', async () => {
    const app2 = buildApp({ db, port: 3838, webPort: 5174, jetzt: () => Date.UTC(2026, 0, 15) });
    const zugelassen = await app2.inject({ method: 'POST', url: '/api/buchungen', payload: bankgebuehr('2025-01-31'), headers: { origin: 'http://127.0.0.1:3838' } });
    expect(zugelassen.statusCode).toBe(201);
    const vite = await app2.inject({ method: 'POST', url: '/api/buchungen', payload: bankgebuehr('2025-02-28'), headers: { origin: 'http://localhost:5174' } });
    expect(vite.statusCode).toBe(201);
    const alterPort = await app2.inject({ method: 'POST', url: '/api/buchungen', payload: bankgebuehr('2025-03-31'), headers: { origin: 'http://127.0.0.1:3737' } });
    expect(alterPort.statusCode).toBe(403);
    await app2.close();
  });
});

describe('API Jahresgrenzen', () => {
  it('lehnt jahr/bis außerhalb 2000–2100 mit 400 ab', async () => {
    const urls = [
      '/api/anlagen/1/afa-plan?bis=1000000000',
      '/api/auswertungen/anlagenspiegel?jahr=1999',
      '/api/auswertungen/bilanz?jahr=2101',
      '/api/auswertungen/guv?jahr=99999',
      '/api/auswertungen/saldenliste?jahr=1',
      '/api/auswertungen/journal?jahr=3000',
      '/api/geschaeftsjahre/1000000000/abschluss',
      '/api/pruefungen?jahr=1000000000',
      '/api/dashboard?jahr=1000000000',
      '/api/protokoll?jahr=1999',
      '/api/buchungen?jahr=1999',
      '/api/kontoauszug-saldo?jahr=1999',
    ];
    for (const url of urls) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(400);
    }
  });

  it('GET …/abschluss legt kein Geschäftsjahr an', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/geschaeftsjahre/2030/abschluss' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('offen');
    expect(db.prepare('SELECT COUNT(*) AS n FROM geschaeftsjahr WHERE jahr = 2030').get()).toEqual({ n: 0 });
  });

  it('Abschließen eines Jahres ohne Buchungen legt das Jahr an', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2030/abschliessen', payload: {} });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ jahr: 2030, status: 'abgeschlossen' });
  });
});
