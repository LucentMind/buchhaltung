import Database from 'better-sqlite3';
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate, openDb } from '../src/db/connect';
import { DB_DATEI } from '../src/db/datei';
import { entpacke } from '../src/sicherung/archiv';
import { erstelleArchiv } from '../src/sicherung/sichern';
import { pruefeEntpackt, spieleEin, umbenennen } from '../src/sicherung/wiederherstellen';
import { anzahlBuchungen, buche, haengeAn, PDF2, umgebung, type Umgebung } from './sicherungHelfer';

const MIGRATIONEN = fileURLToPath(new URL('../src/db/migrations/', import.meta.url));
let u: Umgebung;
beforeEach(async () => { u = await umgebung(); });
afterEach(async () => u.aufraeumen());

const kontext = () => ({ db: u.db, datenOrdner: u.datenOrdner, dbDatei: DB_DATEI, jetzt: () => u.uhr.ms });

/** Sichert den aktuellen Stand und entpackt ihn nach <wurzel>/neu. */
async function gesichertUndEntpackt() {
  const zip = join(u.wurzel, 'stand.zip');
  await erstelleArchiv(kontext(), zip, 'manuell');
  const neu = join(u.wurzel, 'neu');
  return { neu, manifest: await entpacke(zip, neu) };
}

describe('umbenennen', () => {
  it('wiederholt bei Sperre und gibt bei anderen Fehlern sofort auf', async () => {
    const gesperrt = Object.assign(new Error('gesperrt'), { code: 'EBUSY' });
    const rename = vi.fn().mockImplementationOnce(() => { throw gesperrt; }).mockImplementationOnce(() => { throw gesperrt; }).mockImplementation(() => undefined);
    await umbenennen('a', 'b', { pauseMs: 1, rename });
    expect(rename).toHaveBeenCalledTimes(3);
    const fehlt = vi.fn(() => { throw Object.assign(new Error('fehlt'), { code: 'ENOENT' }); });
    await expect(umbenennen('a', 'b', { pauseMs: 1, rename: fehlt })).rejects.toThrow('fehlt');
    expect(fehlt).toHaveBeenCalledTimes(1);
  });
});

describe('pruefeEntpackt', () => {
  it('sperrt bei neuerer Schema-Version, abweichender Seitengröße und beschädigter DB', async () => {
    const { neu, manifest } = await gesichertUndEntpackt();
    expect(pruefeEntpackt(neu, manifest, u.db)).toEqual({ befunde: [], sperrgrund: null });
    const pfad = join(neu, DB_DATEI);
    const d = new Database(pfad);
    d.prepare('INSERT INTO schema_version (version, angewendet_am) VALUES (99, ?)').run('2030-01-01');
    d.close();
    expect(pruefeEntpackt(neu, manifest, u.db).sperrgrund).toMatch(/neueren Programmversion/);
    const e = new Database(pfad);
    e.prepare('DELETE FROM schema_version WHERE version = 99').run();
    e.pragma('page_size = 8192');
    e.exec('VACUUM');
    e.close();
    expect(pruefeEntpackt(neu, manifest, u.db).sperrgrund).toMatch(/Seitengröße/);
    writeFileSync(pfad, Buffer.alloc(8192, 0x41));
    const r = pruefeEntpackt(neu, manifest, u.db);
    expect(r.sperrgrund).toMatch(/beschädigt/);
    expect(r.befunde.map((b) => b.code)).toContain('DB_INTEGRITAET');
  });
});

describe('spieleEin', () => {
  it('tauscht Ordner und DB; die offene Verbindung sieht den Archivstand', async () => {
    await haengeAn(u.app, await buche(u.app));
    const { neu, manifest } = await gesichertUndEntpackt();
    await haengeAn(u.app, await buche(u.app), PDF2);
    writeFileSync(join(u.datenOrdner, 'exports', 'neu.txt'), 'neu');
    const zaehle = u.db.prepare('SELECT COUNT(*) AS n FROM buchung');
    expect((zaehle.get() as { n: number }).n).toBe(2);
    const alt = join(u.wurzel, 'alt');
    await spieleEin({ db: u.db, datenOrdner: u.datenOrdner, dbPfad: u.dbPfad }, neu, manifest.datenbankDatei, alt);
    expect((zaehle.get() as { n: number }).n).toBe(1);
    expect(readdirSync(join(u.datenOrdner, 'belege'))).toHaveLength(1);
    expect(existsSync(join(u.datenOrdner, 'exports', 'neu.txt'))).toBe(false);
    expect(existsSync(join(alt, 'exports', 'neu.txt'))).toBe(true);
    expect(u.db.pragma('journal_mode', { simple: true })).toBe('wal');
  });

  it('migriert eine Sicherung mit älterem Schema', async () => {
    const alteMigrationen = join(u.wurzel, 'migrationen-alt');
    mkdirSync(alteMigrationen);
    for (const f of readdirSync(MIGRATIONEN).filter((f) => f < '0007')) cpSync(join(MIGRATIONEN, f), join(alteMigrationen, f));
    const altDaten = join(u.wurzel, 'altdaten');
    mkdirSync(altDaten);
    const altDb = openDb(join(altDaten, DB_DATEI));
    migrate(altDb, alteMigrationen);
    const zip = join(u.wurzel, 'alt.zip');
    await erstelleArchiv({ db: altDb, datenOrdner: altDaten, dbDatei: DB_DATEI, jetzt: () => u.uhr.ms }, zip, 'manuell');
    altDb.close();
    const neu = join(u.wurzel, 'neu-alt');
    const m = await entpacke(zip, neu);
    expect(m.schemaVersion).toBe(6);
    await spieleEin({ db: u.db, datenOrdner: u.datenOrdner, dbPfad: u.dbPfad }, neu, m.datenbankDatei, join(u.wurzel, 'alt2'));
    expect((u.db.prepare('SELECT MAX(version) AS v FROM schema_version').get() as { v: number }).v).toBe(7);
    expect((u.db.pragma('table_info(stammdaten)') as { name: string }[]).map((c) => c.name)).toContain('bundesland');
  });

  it('tauscht bei gesperrtem Ordner zurück und lässt die DB unberührt', async () => {
    await haengeAn(u.app, await buche(u.app));
    const { neu, manifest } = await gesichertUndEntpackt();
    await buche(u.app);
    writeFileSync(join(u.datenOrdner, 'exports', 'neu.txt'), 'neu');
    const rename = (von: string, nach: string) => {
      if (von === join(neu, 'exports')) throw Object.assign(new Error('gesperrt'), { code: 'EBUSY' });
      renameSync(von, nach);
    };
    await expect(spieleEin({ db: u.db, datenOrdner: u.datenOrdner, dbPfad: u.dbPfad, pauseMs: 1, rename }, neu, manifest.datenbankDatei, join(u.wurzel, 'alt'))).rejects.toThrow('gesperrt');
    expect(anzahlBuchungen(u.db)).toBe(2);
    expect(existsSync(join(u.datenOrdner, 'exports', 'neu.txt'))).toBe(true);
    expect(readdirSync(join(u.datenOrdner, 'belege'))).toHaveLength(1);
    expect(existsSync(join(neu, 'belege'))).toBe(true);
  });
});
