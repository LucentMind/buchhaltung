import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { migrate, openDb } from '../src/db/connect';
import { seed } from '../src/db/seed';
import { testDb } from './helfer';

const quelle = fileURLToPath(new URL('../src/db/migrations/', import.meta.url));

/** Datenbank auf Stand Migration 4, wie sie vor der Umstellung VST7 → 1571 angelegt wurde. */
function bisPlanC() {
  const ordner = mkdtempSync(join(tmpdir(), 'bh-mig-'));
  for (const f of ['0001_init.sql', '0002_plan_b.sql', '0003_bankimport_smart.sql', '0004_plan_c.sql']) copyFileSync(join(quelle, f), join(ordner, f));
  const db = openDb(':memory:');
  migrate(db, ordner);
  seed(db);
  db.prepare("UPDATE konto SET name = 'Abziehbare Vorsteuer 7 %', aktiv = 1 WHERE nummer = '1575'").run();
  db.prepare("UPDATE steuerschluessel SET steuerkonto_id = (SELECT id FROM konto WHERE nummer = '1575') WHERE code = 'VST7'").run();
  db.prepare("DELETE FROM konto WHERE nummer = '1571'").run();
  return db;
}

const vst7Konto = (db: ReturnType<typeof openDb>) =>
  (db.prepare(`SELECT k.nummer FROM steuerschluessel s JOIN konto k ON k.id = s.steuerkonto_id WHERE s.code = 'VST7'`).get() as { nummer: string }).nummer;
const konto = (db: ReturnType<typeof openDb>, nummer: string) => db.prepare('SELECT nummer, name, typ, taxonomie_position, aktiv FROM konto WHERE nummer = ?').get(nummer);

describe('Migration 0005 (Vorsteuer 7 % auf 1571)', () => {
  it('neue Datenbank: VST7 bucht auf 1571, 1575 ist inaktiv', () => {
    const db = testDb();
    expect(vst7Konto(db)).toBe('1571');
    expect(konto(db, '1571')).toMatchObject({ name: 'Abziehbare Vorsteuer 7 %', typ: 'steuer', taxonomie_position: 'bs.ass.currAss.receiv.other.vat', aktiv: 1 });
    expect(konto(db, '1575')).toMatchObject({ name: 'Abziehbare Vorsteuer 16 %', aktiv: 0 });
  });

  it('bestehende Datenbank: legt 1571 an, stellt VST7 um und benennt das unbebuchte 1575 nach DATEV um', () => {
    const db = bisPlanC();
    migrate(db);
    seed(db);
    expect(vst7Konto(db)).toBe('1571');
    expect(konto(db, '1571')).toMatchObject({ name: 'Abziehbare Vorsteuer 7 %', typ: 'steuer', taxonomie_position: 'bs.ass.currAss.receiv.other.vat', aktiv: 1 });
    expect(konto(db, '1575')).toMatchObject({ name: 'Abziehbare Vorsteuer 16 %', aktiv: 0 });
  });

  it('lässt ein bebuchtes 1575 unverändert', () => {
    const db = bisPlanC();
    db.prepare("INSERT INTO geschaeftsjahr (jahr) VALUES (2025)").run();
    db.prepare("INSERT INTO buchung (geschaeftsjahr_id, datum, belegnummer, text, herkunft) VALUES (1, '2025-01-02', 'X', 'T', 'manuell')").run();
    db.prepare("INSERT INTO buchungszeile (buchung_id, konto_id, seite, betrag_cent) VALUES (1, (SELECT id FROM konto WHERE nummer = '1575'), 'soll', 7)").run();
    migrate(db);
    expect(vst7Konto(db)).toBe('1571');
    expect(konto(db, '1575')).toMatchObject({ name: 'Abziehbare Vorsteuer 7 %', aktiv: 1 });
  });
});
