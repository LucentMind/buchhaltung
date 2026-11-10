import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { aendereVorlage, erstelleVorlage, holeVorlage, leseVorlagen, loescheVorlage, vorlageVorschlag } from '../src/dienste/vorlagen';
import { KonfliktFehler, ValidierungsFehler } from '../src/fehler';
import { testDb } from './helfer';

describe('Vorlagen', () => {
  it('listet die Seed-Vorlagen mit Kontonamen', () => {
    const db = testDb();
    const alle = leseVorlagen(db);
    expect(alle.map((v) => v.name)).toEqual(['Bankgebühren', 'IHK-Beitrag', 'Bundesanzeiger / eBilanz-Online', 'Umsatzsteuer-Erstattung', 'Auslagenerstattung (Bank)', 'Auslagenerstattung (Kasse)']);
    expect(alle[0]).toMatchObject({ gegenkonto: '4970', gegenkontoName: 'Nebenkosten des Geldverkehrs', finanzkonto: '1200', finanzkontoName: 'Bank', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: 'bankgeb|kontof' });
  });

  it('legt an, ändert, löscht; Name eindeutig, Konto muss existieren', () => {
    const db = testDb();
    const v = erstelleVorlage(db, { name: 'Versicherung', textMuster: 'Haftpflicht', gegenkonto: '4360', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: 'versicherung', projektId: null });
    expect(v).toMatchObject({ id: 7, name: 'Versicherung', gegenkontoName: 'Versicherungen' });
    expect(() => erstelleVorlage(db, { ...v, name: 'Bankgebühren' })).toThrow(KonfliktFehler);
    expect(() => erstelleVorlage(db, { ...v, name: 'x', gegenkonto: '9999' })).toThrow(ValidierungsFehler);
    expect(aendereVorlage(db, v.id, { ...v, textMuster: 'Betriebshaftpflicht' }).textMuster).toBe('Betriebshaftpflicht');
    loescheVorlage(db, v.id);
    expect(() => holeVorlage(db, v.id)).toThrow(/nicht gefunden/);
  });

  it('schlägt die erste passende Vorlage mit passender Richtung vor', () => {
    const db = testDb();
    expect(vorlageVorschlag(db, 'SPARKASSE Kontoführungsentgelt 02/2025', 'ausgabe')?.name).toBe('Bankgebühren');
    expect(vorlageVorschlag(db, 'Kontoführungsentgelt', 'einnahme')).toBeNull();
    expect(vorlageVorschlag(db, 'FINANZAMT Erstattung USt 2024', 'einnahme')?.name).toBe('Umsatzsteuer-Erstattung');
    expect(vorlageVorschlag(db, 'IHK Berlin Beitrag 2025', 'ausgabe')?.name).toBe('IHK-Beitrag');
    expect(vorlageVorschlag(db, 'Amazon Bestellung', 'ausgabe')).toBeNull();
  });
});

describe('API Vorlagen', () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    app = buildApp({ db: testDb() });
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
  });

  it('CRUD über HTTP und Buchen aus Vorlage setzt die Herkunft', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/vorlagen' })).json()).toHaveLength(6);
    const neu = await app.inject({ method: 'POST', url: '/api/vorlagen', payload: { name: 'Hosting', gegenkonto: '4950', richtung: 'ausgabe', steuerschluessel: 'VST19' } });
    expect(neu.statusCode).toBe(201);
    const id = neu.json().id as number;
    expect((await app.inject({ method: 'PUT', url: `/api/vorlagen/${id}`, payload: { ...(neu.json() as object), name: 'Hosting Hetzner' } })).json().name).toBe('Hosting Hetzner');
    const buchung = await app.inject({ method: 'POST', url: '/api/buchungen', payload: {
      art: 'einfach', datum: '2025-04-30', text: 'Hosting April', richtung: 'ausgabe', bruttoCent: 1190, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'VST19', vorlageId: id,
    } });
    expect(buchung.statusCode).toBe(201);
    expect(buchung.json().herkunft).toBe('vorlage');
    const fremd = await app.inject({ method: 'POST', url: '/api/buchungen', payload: {
      art: 'einfach', datum: '2025-04-30', text: 'x', richtung: 'ausgabe', bruttoCent: 100, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'KEIN', vorlageId: 999,
    } });
    expect(fremd.statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/vorlagen/${id}` })).statusCode).toBe(204);
  });
});

describe('Vorlagen mit Ist-Schlüssel', () => {
  it('lehnt UST19_NF und UST7_NF ab', () => {
    const db = testDb();
    const v = { name: 'Erlös', textMuster: 'Zahlung', gegenkonto: '8400', finanzkonto: '1200', richtung: 'einnahme', steuerschluessel: 'UST19_NF', importRegex: null, projektId: null } as const;
    expect(() => erstelleVorlage(db, v)).toThrow(/UST19_NF ist Rechnungen vorbehalten/);
    const ok = erstelleVorlage(db, { ...v, steuerschluessel: 'UST19' });
    expect(() => aendereVorlage(db, ok.id, { ...v, steuerschluessel: 'UST7_NF' })).toThrow(ValidierungsFehler);
  });
});
