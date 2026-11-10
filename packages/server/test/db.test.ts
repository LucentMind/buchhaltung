import { describe, expect, it } from 'vitest';
import { migrate, openDb } from '../src/db/connect';
import { DB_DATEI } from '../src/db/datei';
import { seed } from '../src/db/seed';
import { testDb } from './helfer';

function tabellen(db: ReturnType<typeof openDb>): string[] {
  return (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all() as { name: string }[]).map((r) => r.name);
}

describe('Datenbank', () => {
  it('legt alle Tabellen an und merkt sich die Version', () => {
    const db = openDb(':memory:');
    const angewendet = migrate(db);
    expect(angewendet).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(tabellen(db)).toEqual(
      expect.arrayContaining(['aenderungsprotokoll', 'buchung', 'buchungszeile', 'geschaeftsjahr', 'klaerung', 'konto', 'migration_ebwert', 'schema_version', 'steuerschluessel']),
    );
    expect(migrate(db)).toEqual([]);
  });

  it('erzwingt Fremdschlüssel', () => {
    const db = testDb();
    expect(() => db.prepare(`INSERT INTO buchung (geschaeftsjahr_id, datum, belegnummer, text, herkunft) VALUES (999, '2025-01-01', 'x', 'x', 'manuell')`).run()).toThrow(/FOREIGN KEY/);
  });

  it('seedet Konten und Steuerschlüssel idempotent', () => {
    const db = testDb();
    seed(db);
    const konten = db.prepare('SELECT COUNT(*) AS n FROM konto').get() as { n: number };
    expect(konten.n).toBe(50);
    const bank = db.prepare(`SELECT nummer, name, typ, aktiv FROM konto WHERE nummer = '1200'`).get();
    expect(bank).toEqual({ nummer: '1200', name: 'Bank', typ: 'aktiv', aktiv: 1 });
    const vst = db.prepare(`SELECT s.code, s.satz_prozent, k.nummer FROM steuerschluessel s LEFT JOIN konto k ON k.id = s.steuerkonto_id WHERE s.code = 'VST19'`).get();
    expect(vst).toEqual({ code: 'VST19', satz_prozent: 19, nummer: '1576' });
    const kein = db.prepare(`SELECT steuerkonto_id FROM steuerschluessel WHERE code = 'KEIN'`).get();
    expect(kein).toEqual({ steuerkonto_id: null });
    const rc = db.prepare(`SELECT s.satz_prozent, k.nummer FROM steuerschluessel s JOIN konto k ON k.id = s.steuerkonto_id WHERE s.code = 'RC19_DRITT'`).get();
    expect(rc).toEqual({ satz_prozent: 19, nummer: '1577' });
  });

  it('lehnt Zeilen mit Betrag 0 und ungültiger Seite ab', () => {
    const db = testDb();
    db.prepare(`INSERT INTO geschaeftsjahr (jahr) VALUES (2025)`).run();
    const gj = db.prepare(`SELECT id FROM geschaeftsjahr WHERE jahr = 2025`).get() as { id: number };
    const info = db.prepare(`INSERT INTO buchung (geschaeftsjahr_id, datum, belegnummer, text, herkunft) VALUES (?, '2025-01-01', '2025-01-001', 'Test', 'manuell')`).run(gj.id);
    const konto = db.prepare(`SELECT id FROM konto WHERE nummer = '1200'`).get() as { id: number };
    expect(() => db.prepare(`INSERT INTO buchungszeile (buchung_id, konto_id, seite, betrag_cent) VALUES (?, ?, 'soll', 0)`).run(info.lastInsertRowid, konto.id)).toThrow(/CHECK/);
    expect(() => db.prepare(`INSERT INTO buchungszeile (buchung_id, konto_id, seite, betrag_cent) VALUES (?, ?, 'links', 1)`).run(info.lastInsertRowid, konto.id)).toThrow(/CHECK/);
  });
});

describe('Datenbankdatei', () => {
  it('heißt buchhaltung.sqlite', () => {
    expect(DB_DATEI).toBe('buchhaltung.sqlite');
  });
});
