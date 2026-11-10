import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { deaktivierungsSperre, kontoAendern, kontoAnlegen, leseKonten } from '../src/dienste/konten';
import { erstelleVorlage } from '../src/dienste/vorlagen';
import { NichtGefundenFehler, ValidierungsFehler } from '../src/fehler';
import { testDb } from './helfer';

function aufbau() {
  const db = testDb();
  const jahre = new Geschaeftsjahre(db);
  const buchungen = new Buchungen(db, jahre);
  const buche = (datum: string, gegenkonto: string) =>
    buchungen.erstellen({ art: 'einfach', datum, text: 'Test', richtung: 'ausgabe', bruttoCent: 1000, finanzkonto: '1200', gegenkonto, steuerschluessel: 'KEIN', vorlageId: null });
  return { db, jahre, buche };
}

const konto = (nummer: string, name: string, typ: 'aktiv' | 'aufwand' = 'aufwand', aktiv = true) => ({ nummer, name, typ, taxonomiePosition: null, aktiv });

describe('Kontenverwaltung', () => {
  it('legt an, lehnt doppelte Nummern ab und liest aktive oder alle Konten', () => {
    const { db } = aufbau();
    expect(kontoAnlegen(db, konto('4925', 'Telefax und Internetkosten'))).toMatchObject({ nummer: '4925', name: 'Telefax und Internetkosten', typ: 'aufwand', aktiv: true });
    expect(() => kontoAnlegen(db, konto('4925', 'Doppelt'))).toThrow(/existiert bereits/);
    kontoAnlegen(db, konto('4200', 'Raumkosten', 'aufwand', false));
    expect(leseKonten(db, true).some((k) => k.nummer === '4200')).toBe(false);
    expect(leseKonten(db).some((k) => k.nummer === '4200')).toBe(true);
  });

  it('benennt um, auch mit Buchungen; Typwechsel nur ohne Buchungen', () => {
    const { db, buche } = aufbau();
    kontoAnlegen(db, konto('4925', 'Internet'));
    buche('2026-03-01', '4925');
    expect(kontoAendern(db, '4925', konto('4925', 'Telefax und Internetkosten')).name).toBe('Telefax und Internetkosten');
    expect(() => kontoAendern(db, '4925', konto('4925', 'Telefax und Internetkosten', 'aktiv'))).toThrow(/Kontotyp.*Buchungen/);
    kontoAnlegen(db, konto('4200', 'Raumkosten'));
    expect(kontoAendern(db, '4200', konto('4200', 'Raumkosten', 'aktiv')).typ).toBe('aktiv');
    expect(() => kontoAendern(db, '4201', konto('4201', 'Fehlt'))).toThrow(NichtGefundenFehler);
    expect(() => kontoAendern(db, '4200', konto('4201', 'Andere Nummer'))).toThrow(/Kontonummer kann nicht geändert werden/);
  });

  it('deaktiviert nur, wenn nichts das Konto mehr braucht; aktivieren geht immer', () => {
    const { db, jahre, buche } = aufbau();
    kontoAnlegen(db, konto('4200', 'Raumkosten'));
    expect(deaktivierungsSperre(db, '4200')).toBeNull();
    expect(kontoAendern(db, '4200', konto('4200', 'Raumkosten', 'aufwand', false)).aktiv).toBe(false);
    expect(kontoAendern(db, '4200', konto('4200', 'Raumkosten', 'aufwand', true)).aktiv).toBe(true);

    expect(deaktivierungsSperre(db, '4970')).toMatch(/bucht selbst/);
    expect(deaktivierungsSperre(db, '1576')).toMatch(/bucht selbst/);
    expect(deaktivierungsSperre(db, '1549')).toMatch(/bucht selbst/);
    expect(deaktivierungsSperre(db, '1540')).toMatch(/bucht selbst/);
    expect(deaktivierungsSperre(db, '4380')).toMatch(/Vorlage „IHK-Beitrag“/);

    buche('2025-03-01', '4200');
    expect(deaktivierungsSperre(db, '4200')).toMatch(/offenen Jahr 2025/);
    expect(() => kontoAendern(db, '4200', konto('4200', 'Raumkosten', 'aufwand', false))).toThrow(ValidierungsFehler);
    jahre.abschliessen(2025);
    expect(deaktivierungsSperre(db, '4200')).toBeNull();

    kontoAnlegen(db, konto('4930', 'Bürobedarf'));
    erstelleVorlage(db, { name: 'Büro', textMuster: 'Büro', gegenkonto: '4930', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'VST19', importRegex: null, projektId: null });
    expect(() => kontoAendern(db, '4930', konto('4930', 'Bürobedarf', 'aufwand', false))).toThrow(/Vorlage „Büro“/);
  });

  it('API antwortet beim gesperrten Deaktivieren mit 400 und Meldung', async () => {
    const app = buildApp({ db: testDb() });
    await app.ready();
    const antwort = await app.inject({ method: 'PUT', url: '/api/konten/4970', payload: { nummer: '4970', name: 'Nebenkosten des Geldverkehrs', typ: 'aufwand', aktiv: false } });
    expect(antwort.statusCode).toBe(400);
    expect(antwort.body).toContain('kann nicht deaktiviert werden');
    await app.close();
  });
});
