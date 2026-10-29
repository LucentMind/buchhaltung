import { SAMMELKONTO_ERGEBNIS, VORLAGEN_VORBELEGT } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { seed } from '../src/db/seed';
import { testDb } from './helfer';

describe('Schema Plan B', () => {
  it('legt die neuen Tabellen an', () => {
    const db = testDb();
    const tabellen = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all() as { name: string }[]).map((t) => t.name);
    expect(tabellen).toEqual(expect.arrayContaining(['anlage', 'vorlage', 'bankimport_profil', 'kontoauszug_saldo', 'einstellung']));
    expect((db.prepare('SELECT MAX(version) AS v FROM schema_version').get() as { v: number }).v).toBe(9);
  });

  it('seedet das Sammelkonto 9990 und die vier Standardvorlagen, idempotent', () => {
    const db = testDb();
    expect(db.prepare('SELECT nummer, typ FROM konto WHERE nummer = ?').get(SAMMELKONTO_ERGEBNIS)).toEqual({ nummer: '9990', typ: 'eigenkapital_ergebnis' });
    const vorlagen = db.prepare('SELECT v.name, g.nummer AS gegenkonto, f.nummer AS finanzkonto, v.richtung, s.code AS steuer, v.import_regex FROM vorlage v JOIN konto g ON g.id = v.gegenkonto_id JOIN konto f ON f.id = v.finanzkonto_id LEFT JOIN steuerschluessel s ON s.id = v.steuerschluessel_id ORDER BY v.id').all();
    expect(vorlagen).toHaveLength(VORLAGEN_VORBELEGT.length);
    expect(vorlagen[0]).toEqual({ name: 'Bankgebühren', gegenkonto: '4970', finanzkonto: '1200', richtung: 'ausgabe', steuer: 'KEIN', import_regex: 'bankgeb|kontof' });
    expect(vorlagen[3]).toMatchObject({ name: 'Umsatzsteuer-Erstattung', gegenkonto: '1790', richtung: 'einnahme' });
    seed(db);
    expect((db.prepare('SELECT COUNT(*) AS n FROM vorlage').get() as { n: number }).n).toBe(4);
  });

  it('spielt eine gelöschte Standardvorlage beim nächsten Start nicht wieder ein', () => {
    const db = testDb();
    db.prepare('DELETE FROM vorlage WHERE name = ?').run('IHK-Beitrag');
    seed(db);
    expect(db.prepare('SELECT id FROM vorlage WHERE name = ?').get('IHK-Beitrag')).toBeUndefined();
    expect((db.prepare('SELECT COUNT(*) AS n FROM vorlage').get() as { n: number }).n).toBe(3);
    expect(db.prepare(`SELECT wert FROM einstellung WHERE schluessel = 'vorlagen_vorbelegt'`).get()).toEqual({ wert: '1' });
  });

  it('kontoauszug_saldo ist je Konto und Datum eindeutig', () => {
    const db = testDb();
    const konto = (db.prepare(`SELECT id FROM konto WHERE nummer = '1200'`).get() as { id: number }).id;
    db.prepare('INSERT INTO kontoauszug_saldo (konto_id, datum, saldo_cent) VALUES (?, ?, ?)').run(konto, '2025-06-30', 100);
    expect(() => db.prepare('INSERT INTO kontoauszug_saldo (konto_id, datum, saldo_cent) VALUES (?, ?, ?)').run(konto, '2025-06-30', 200)).toThrow(/UNIQUE/);
  });
});
