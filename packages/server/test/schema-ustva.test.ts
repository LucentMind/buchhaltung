import { describe, expect, it } from 'vitest';
import { testDb } from './helfer';

describe('Migration 0008 (Voranmeldung)', () => {
  it('legt ustva_jahr und ustva_abgabe mit Prüfungen an', () => {
    const db = testDb();
    db.prepare("INSERT INTO ustva_jahr (jahr, zeitraum, dauerfrist, svz_cent, geaendert_am) VALUES (2026, 'monat', 1, 100, 'x')").run();
    expect(() => db.prepare("INSERT INTO ustva_jahr (jahr, zeitraum, dauerfrist, svz_cent, geaendert_am) VALUES (2027, 'woche', 0, NULL, 'x')").run()).toThrow();
    const abgabe = db.prepare("INSERT INTO ustva_abgabe (jahr, zeitraum, version, uebermittelt_am, kennzahlen_json, kz83_cent, erstellt_am) VALUES (2026, ?, 1, '2026-04-09', '{}', 0, 'x')");
    abgabe.run('03');
    expect(() => abgabe.run('03')).toThrow();
    expect(() => abgabe.run('13')).toThrow();
    expect(db.prepare("SELECT notiz FROM ustva_abgabe WHERE zeitraum = '03'").get()).toEqual({ notiz: '' });
  });

  it('legt Konto 1781 über den Seed an', () => {
    expect(testDb().prepare("SELECT typ, aktiv FROM konto WHERE nummer = '1781'").get()).toEqual({ typ: 'steuer', aktiv: 1 });
  });
});
