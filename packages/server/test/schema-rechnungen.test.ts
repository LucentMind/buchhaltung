import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate, openDb } from '../src/db/connect';
import { seed } from '../src/db/seed';
import { testDb } from './helfer';

const MIGRATIONEN = fileURLToPath(new URL('../src/db/migrations/', import.meta.url));
const temp: string[] = [];
afterEach(() => temp.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('Migration 0011 Rechnungen', () => {
  it('legt die Tabellen an, setzt Standardwerte und Versteuerung ist', () => {
    const db = testDb();
    const tabellen = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]).map((r) => r.name);
    expect(tabellen).toEqual(expect.arrayContaining(['rechnung_einstellung', 'nummernkreis', 'kunde', 'artikel', 'rechnung', 'rechnung_position', 'zahlung_zuordnung', 'mahnung']));
    expect(db.prepare('SELECT format_rechnung, format_kunde, zahlungsziel_tage, bagatell_cent, mahnfrist_tage FROM rechnung_einstellung').get()).toEqual({
      format_rechnung: 'R-{N:5}', format_kunde: 'K-{N:5}', zahlungsziel_tage: 14, bagatell_cent: 500, mahnfrist_tage: 10,
    });
    expect(db.prepare('SELECT versteuerung FROM stammdaten WHERE id = 1').get()).toEqual({ versteuerung: 'ist' });
  });

  it('seed legt Ist-Schlüssel und Konten an', () => {
    const db = testDb();
    expect(db.prepare(`SELECT s.code, k.nummer FROM steuerschluessel s JOIN konto k ON k.id = s.steuerkonto_id WHERE s.code LIKE '%_NF' ORDER BY s.code`).all()).toEqual([
      { code: 'UST19_NF', nummer: '1766' },
      { code: 'UST7_NF', nummer: '1761' },
    ]);
    const konten = (db.prepare(`SELECT nummer FROM konto WHERE nummer IN ('1761', '1766', '2401', '2406') AND aktiv = 1 ORDER BY nummer`).all() as { nummer: string }[]).map((r) => r.nummer);
    expect(konten).toEqual(['1761', '1766', '2401', '2406']);
  });

  it('erzwingt Rechnungsart, Status und eindeutige Nummer', () => {
    const db = testDb();
    db.prepare(`INSERT INTO kunde (nummer, typ, name, format) VALUES ('K-00001', 'unternehmen', 'Kundenfirma GmbH', 'zugferd')`).run();
    const neu = db.prepare(`INSERT INTO rechnung (art, nummer, status, kunde_id, rechnungsdatum, leistung_von, preisart, format) VALUES (?, ?, ?, 1, '2026-11-02', '2026-10-01', 'netto', 'zugferd')`);
    neu.run('rechnung', 'R-00012', 'festgeschrieben');
    expect(() => neu.run('rechnung', 'R-00012', 'festgeschrieben')).toThrow(/UNIQUE/);
    expect(() => neu.run('gutschrift', null, 'entwurf')).toThrow(/CHECK/);
    expect(() => neu.run('rechnung', null, 'bezahlt')).toThrow(/CHECK/);
    neu.run('rechnung', null, 'entwurf');
    neu.run('rechnung', null, 'entwurf');
  });

  it('Zuordnung lässt sich nur einmal lösen; Indizes für Umbuchung, Kunde und Mahnung', () => {
    const db = testDb();
    db.prepare(`INSERT INTO kunde (nummer, typ, name, format) VALUES ('K-00001', 'unternehmen', 'Kundenfirma GmbH', 'zugferd')`).run();
    db.prepare(`INSERT INTO rechnung (art, nummer, status, kunde_id, rechnungsdatum, leistung_von, preisart, format) VALUES ('rechnung', 'R-00012', 'festgeschrieben', 1, '2026-11-02', '2026-10-01', 'netto', 'zugferd')`).run();
    const ins = db.prepare(`INSERT INTO zahlung_zuordnung (rechnung_id, kunde_id, art, datum, betrag_cent, storno_fuer_zuordnung_id) VALUES (1, 1, ?, '2026-11-10', ?, ?)`);
    ins.run('zahlung', 100, null);
    ins.run('zahlung', 200, null);
    ins.run('zahlung_storno', -100, 1);
    expect(() => ins.run('zahlung_storno', -100, 1)).toThrow(/UNIQUE/);
    ins.run('zahlung_storno', -200, 2);
    const indizes = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'`).all() as { name: string }[]).map((r) => r.name);
    expect(indizes).toEqual(expect.arrayContaining(['idx_zuordnung_storno_fuer', 'idx_zuordnung_umbuchung', 'idx_zuordnung_kunde', 'idx_mahnung_rechnung']));
  });

  it('baut beleg um: XML erlaubt, vorhandene Zeilen bleiben', () => {
    const alt = mkdtempSync(join(tmpdir(), 'mig-'));
    temp.push(alt);
    for (const f of readdirSync(MIGRATIONEN).filter((f) => f < '0011')) cpSync(join(MIGRATIONEN, f), join(alt, f));
    const db = openDb(':memory:');
    migrate(db, alt);
    seed(db);
    db.prepare(`INSERT INTO geschaeftsjahr (jahr) VALUES (2026)`).run();
    db.prepare(`INSERT INTO buchung (geschaeftsjahr_id, datum, belegnummer, text, herkunft) VALUES (1, '2026-01-02', '2026-01-001', 'x', 'manuell')`).run();
    db.prepare(`INSERT INTO beleg (buchung_id, sha256, dateiname_original, mime, groesse_bytes) VALUES (1, ?, 'a.pdf', 'application/pdf', 10)`).run('a'.repeat(64));
    migrate(db);
    expect(db.prepare('SELECT buchung_id, dateiname_original FROM beleg').all()).toEqual([{ buchung_id: 1, dateiname_original: 'a.pdf' }]);
    db.prepare(`INSERT INTO beleg (buchung_id, sha256, dateiname_original, mime, groesse_bytes) VALUES (1, ?, 'r.xml', 'application/xml', 10)`).run('b'.repeat(64));
    expect(() => db.prepare(`INSERT INTO beleg (buchung_id, sha256, dateiname_original, mime, groesse_bytes) VALUES (1, ?, 'r.txt', 'text/plain', 10)`).run('c'.repeat(64))).toThrow(/CHECK/);
    db.prepare('DELETE FROM buchung WHERE id = 1').run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM beleg').get()).toEqual({ n: 0 });
  });
});
