import { StammdatenSchema } from '@buchhaltung/shared';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { migrate, openDb } from '../src/db/connect';
import { MUSTER_STAMMDATEN } from '../src/demo/stammdaten';
import { leseStammdaten } from '../src/dienste/stammdaten';
import { testDb } from './helfer';

const quelle = fileURLToPath(new URL('../src/db/migrations/', import.meta.url));

describe('Migration 0007 (Bundesland)', () => {
  it('setzt Bayern als Standard und erlaubt nur die 16 Kürzel', () => {
    const db = testDb();
    expect(db.prepare('SELECT bundesland FROM stammdaten WHERE id = 1').get()).toEqual({ bundesland: 'BY' });
    db.prepare("UPDATE stammdaten SET bundesland = 'NW'").run();
    expect(() => db.prepare("UPDATE stammdaten SET bundesland = 'XX'").run()).toThrow();
  });

  it('bestehende Datenbank mit gefüllten Stammdaten: Bundesland wird Bayern, Stammdaten bleiben gültig', () => {
    const ordner = mkdtempSync(join(tmpdir(), 'bh-mig-'));
    for (const f of ['0001_init.sql', '0002_plan_b.sql', '0003_bankimport_smart.sql', '0004_plan_c.sql', '0005_vorsteuer_7_1571.sql', '0006_agent.sql']) {
      copyFileSync(join(quelle, f), join(ordner, f));
    }
    const db = openDb(':memory:');
    migrate(db, ordner);
    const m = MUSTER_STAMMDATEN;
    db.prepare(
      `UPDATE stammdaten SET firma = ?, strasse = ?, hausnummer = ?, plz = ?, ort = ?, registergericht = ?, handelsregisternummer = ?,
         steuernummer = ?, finanzamt = ?, geschaeftsfuehrer = ?, gesellschafter = ?, angaben_unter_bilanz = ? WHERE id = 1`,
    ).run(m.firma, m.strasse, m.hausnummer, m.plz, m.ort, m.registergericht, m.handelsregisternummer, m.steuernummer, m.finanzamt, m.geschaeftsfuehrer, m.gesellschafter, m.angabenUnterBilanz);
    expect(() => db.prepare('SELECT bundesland FROM stammdaten').get()).toThrow();

    copyFileSync(join(quelle, '0007_bundesland.sql'), join(ordner, '0007_bundesland.sql'));
    migrate(db, ordner);

    const s = leseStammdaten(db);
    expect(s.bundesland).toBe('BY');
    expect(s.steuernummer).toBe('181/815/08155');
    // Bis 0007 gibt es die Spalte versteuerung noch nicht; das Schema ergänzt den Standard.
    expect(StammdatenSchema.parse(s)).toEqual({ ...s, versteuerung: 'ist' });
  });
});
