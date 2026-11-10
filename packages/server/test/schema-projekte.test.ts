import { describe, expect, it } from 'vitest';
import { testDb } from './helfer';

describe('Migration 0012 Projekte', () => {
  it('legt Tabellen und Spalten an, aber keine Projekte', () => {
    const db = testDb();
    const tabellen = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]).map((r) => r.name);
    expect(tabellen).toEqual(expect.arrayContaining(['projekt', 'buchung_projekt', 'projekt_verlauf', 'konto_kategorie', 'anlage_afa_buchung']));
    const spalten = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((s) => s.name);
    expect(spalten('kunde')).toContain('standard_projekt_id');
    expect(spalten('rechnung')).toContain('projekt_id');
    expect(spalten('vorlage')).toContain('projekt_id');
    expect(spalten('anlage')).toContain('projekt_id');
    expect(db.prepare('SELECT COUNT(*) AS n FROM projekt').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT MAX(version) AS v FROM schema_version').get()).toEqual({ v: 12 });
  });

  it('erzwingt Status, Kürzel, Ton und Ende nach Start', () => {
    const db = testDb();
    const neu = db.prepare(`INSERT INTO projekt (name, kuerzel, ton, status, start_datum, ende_datum) VALUES (?, ?, ?, ?, ?, ?)`);
    neu.run('Alpha', 'AL', 1, 'aktiv', '2025-01-01', null);
    expect(() => neu.run('Alpha', 'A2', 1, 'aktiv', '2025-01-01', null)).toThrow(/UNIQUE/);
    expect(() => neu.run('Beta', 'AL', 1, 'aktiv', '2025-01-01', null)).toThrow(/UNIQUE/);
    expect(() => neu.run('Beta', 'BE', 1, 'pausiert', '2025-01-01', null)).toThrow(/CHECK/);
    expect(() => neu.run('Beta', 'BE', 5, 'aktiv', '2025-01-01', null)).toThrow(/CHECK/);
    expect(() => neu.run('Beta', 'BE', 1, 'aktiv', '2025-02-01', '2025-01-01')).toThrow(/CHECK/);
  });

  it('Zuordnung verschwindet mit der Buchung, der Verlauf bleibt', () => {
    const db = testDb();
    db.prepare(`INSERT INTO projekt (name, kuerzel, start_datum) VALUES ('Alpha', 'AL', '2025-01-01')`).run();
    db.prepare(`INSERT INTO geschaeftsjahr (jahr) VALUES (2026)`).run();
    db.prepare(`INSERT INTO buchung (geschaeftsjahr_id, datum, belegnummer, text, herkunft) VALUES (1, '2026-01-05', 'X-1', 'Test', 'manuell')`).run();
    db.prepare(`INSERT INTO buchung_projekt (buchung_id, projekt_id) VALUES (1, 1)`).run();
    db.prepare(`INSERT INTO projekt_verlauf (zeitpunkt, buchung_id, projekt_alt_id, projekt_neu_id, quelle) VALUES ('2026-01-05T00:00:00Z', 1, NULL, 1, 'erfassung')`).run();
    db.prepare('DELETE FROM buchung WHERE id = 1').run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM buchung_projekt').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM projekt_verlauf').get()).toEqual({ n: 1 });
    expect(() => db.prepare(`INSERT INTO projekt_verlauf (zeitpunkt, buchung_id, quelle) VALUES ('x', 1, 'belegeingang')`).run()).toThrow(/CHECK/);
  });
});
