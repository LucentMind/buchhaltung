import { describe, expect, it } from 'vitest';
import { testDb } from './helfer';

describe('Migration 0004 (Plan C)', () => {
  it('legt leere Stammdaten mit dem Standardsatz unter der Bilanz an', () => {
    const db = testDb();
    const s = db.prepare('SELECT * FROM stammdaten').all() as Record<string, unknown>[];
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ id: 1, firma: '', rechtsform: 'GmbH', ort: '', registergericht: '', handelsregisternummer: '', steuernummer: '', finanzamt: '', steuerliche_beratung: 0 });
    expect(String(s[0]!['angaben_unter_bilanz'])).toMatch(/bestehen nicht/);
  });

  it('erlaubt keine zweite Stammdatenzeile', () => {
    const db = testDb();
    expect(() => db.prepare('INSERT INTO stammdaten (id) VALUES (2)').run()).toThrow();
  });

  it('kennt Belege mit Eindeutigkeit je Buchung und Datei', () => {
    const db = testDb();
    db.prepare("INSERT INTO geschaeftsjahr (jahr) VALUES (2025)").run();
    db.prepare("INSERT INTO buchung (geschaeftsjahr_id, datum, belegnummer, text, herkunft) VALUES (1, '2025-01-02', 'X', 'T', 'manuell')").run();
    const ins = db.prepare("INSERT INTO beleg (buchung_id, sha256, dateiname_original, mime, groesse_bytes) VALUES (1, ?, 'a.pdf', 'application/pdf', 10)");
    ins.run('a'.repeat(64));
    expect(() => ins.run('a'.repeat(64))).toThrow();
    db.prepare('DELETE FROM buchung WHERE id = 1').run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM beleg').get()).toEqual({ n: 0 });
  });

  it('läuft als Version 4 nach der Bank-Import-Migration 3 und lässt steuerschluessel unverändert', () => {
    const db = testDb();
    const versionen = (db.prepare('SELECT version FROM schema_version ORDER BY version').all() as { version: number }[]).map((r) => r.version);
    expect(versionen).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const spalten = (db.prepare('PRAGMA table_info(steuerschluessel)').all() as { name: string }[]).map((c) => c.name);
    expect(spalten).not.toContain('umkehrkonto_id');
    const rows = db
      .prepare(
        `SELECT s.code, v.nummer AS vst FROM steuerschluessel s LEFT JOIN konto v ON v.id = s.steuerkonto_id
         WHERE s.code IN ('IGE19', 'RC19_EU', 'RC19_DRITT') ORDER BY s.code`,
      )
      .all();
    expect(rows).toEqual([
      { code: 'IGE19', vst: '1574' },
      { code: 'RC19_DRITT', vst: '1577' },
      { code: 'RC19_EU', vst: '1577' },
    ]);
  });

  it('kennt frist_status mit Eindeutigkeit je Jahr und Art', () => {
    const db = testDb();
    db.prepare("INSERT INTO frist_status (jahr, art, erledigt_am) VALUES (2025, 'ust', '2026-05-01')").run();
    expect(() => db.prepare("INSERT INTO frist_status (jahr, art) VALUES (2025, 'ust')").run()).toThrow();
    expect(() => db.prepare("INSERT INTO frist_status (jahr, art) VALUES (2025, 'lohn')").run()).toThrow();
  });
});
