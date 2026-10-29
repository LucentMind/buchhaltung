import Database from 'better-sqlite3';
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hoechsteMigration, migrate, openDb } from '../src/db/connect';
import { DB_DATEI } from '../src/db/datei';
import { entpacke } from '../src/sicherung/archiv';
import { erstelleArchiv } from '../src/sicherung/sichern';
import { pruefeEntpackt, spieleEin, umbenennen, type RueckgaengigFehler } from '../src/sicherung/wiederherstellen';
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

  it('versucht es standardmäßig achtmal mit wachsender Pause', async () => {
    const gesperrt = Object.assign(new Error('gesperrt'), { code: 'EPERM' });
    let n = 0;
    const rename = vi.fn(() => { if (++n < 8) throw gesperrt; });
    const pausen: number[] = [];
    const warte = async (ms: number) => { pausen.push(ms); };
    await umbenennen('a', 'b', { rename, warte });
    expect(rename).toHaveBeenCalledTimes(8);
    // 100 ms verdoppelnd, gedeckelt bei 2 s: zusammen gut 7 s.
    expect(pausen).toEqual([100, 200, 400, 800, 1600, 2000, 2000]);
    const immer = vi.fn(() => { throw gesperrt; });
    await expect(umbenennen('a', 'b', { pauseMs: 1, rename: immer })).rejects.toThrow('gesperrt');
    expect(immer).toHaveBeenCalledTimes(8);
  });
});

/** Liest die Markierung, dass ein gescheitertes Einspielen nachweislich nichts geändert hat. */
const nichtsGeaendert = (e: unknown): boolean => (e as { nichtsGeaendert?: boolean }).nichtsGeaendert === true;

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
    for (const f of readdirSync(MIGRATIONEN).filter((f) => f < String(hoechsteMigration()).padStart(4, '0'))) cpSync(join(MIGRATIONEN, f), join(alteMigrationen, f));
    const altDaten = join(u.wurzel, 'altdaten');
    mkdirSync(altDaten);
    const altDb = openDb(join(altDaten, DB_DATEI));
    migrate(altDb, alteMigrationen);
    const zip = join(u.wurzel, 'alt.zip');
    await erstelleArchiv({ db: altDb, datenOrdner: altDaten, dbDatei: DB_DATEI, jetzt: () => u.uhr.ms }, zip, 'manuell');
    altDb.close();
    const neu = join(u.wurzel, 'neu-alt');
    const m = await entpacke(zip, neu);
    expect(m.schemaVersion).toBe(hoechsteMigration() - 1);
    await spieleEin({ db: u.db, datenOrdner: u.datenOrdner, dbPfad: u.dbPfad }, neu, m.datenbankDatei, join(u.wurzel, 'alt2'));
    expect((u.db.prepare('SELECT MAX(version) AS v FROM schema_version').get() as { v: number }).v).toBe(hoechsteMigration());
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
    const fehler = await spieleEin({ db: u.db, datenOrdner: u.datenOrdner, dbPfad: u.dbPfad, pauseMs: 1, rename }, neu, manifest.datenbankDatei, join(u.wurzel, 'alt')).catch((e: unknown) => e);
    expect(fehler).toMatchObject({ message: 'gesperrt' });
    expect(nichtsGeaendert(fehler)).toBe(true);
    expect(anzahlBuchungen(u.db)).toBe(2);
    expect(existsSync(join(u.datenOrdner, 'exports', 'neu.txt'))).toBe(true);
    expect(readdirSync(join(u.datenOrdner, 'belege'))).toHaveLength(1);
    expect(existsSync(join(neu, 'belege'))).toBe(true);
  });

  it('bricht bei vorhandenem Ablageordner vor jeder Änderung ab', async () => {
    await haengeAn(u.app, await buche(u.app));
    const { neu, manifest } = await gesichertUndEntpackt();
    await buche(u.app);
    writeFileSync(join(u.datenOrdner, 'exports', 'neu.txt'), 'neu');
    const alt = join(u.wurzel, 'alt');
    mkdirSync(join(alt, 'exports'), { recursive: true });
    writeFileSync(join(alt, 'exports', 'alt.txt'), 'alt');
    const rename = vi.fn();
    const fehler = await spieleEin({ db: u.db, datenOrdner: u.datenOrdner, dbPfad: u.dbPfad, rename }, neu, manifest.datenbankDatei, alt).catch((e: unknown) => e);
    expect((fehler as Error).message).toMatch(/existiert bereits/);
    expect(nichtsGeaendert(fehler)).toBe(true);
    expect(rename).not.toHaveBeenCalled();
    expect(anzahlBuchungen(u.db)).toBe(2);
    expect(existsSync(join(u.datenOrdner, 'exports', 'neu.txt'))).toBe(true);
    expect(readdirSync(join(u.datenOrdner, 'belege'))).toHaveLength(1);
    expect(existsSync(join(alt, 'exports', 'alt.txt'))).toBe(true);
    expect(existsSync(join(neu, 'belege'))).toBe(true);
  });

  it('meldet den ursprünglichen Fehler, tauscht die übrigen Bestandteile trotz fehlgeschlagenem Zurücktauschen zurück und nennt den Rest', async () => {
    await haengeAn(u.app, await buche(u.app));
    const { neu, manifest } = await gesichertUndEntpackt();
    await buche(u.app);
    writeFileSync(join(u.datenOrdner, 'exports', 'neu.txt'), 'neu');
    const alt = join(u.wurzel, 'alt');
    const rename = (von: string, nach: string) => {
      if (von === join(neu, 'exports')) throw Object.assign(new Error('gesperrt'), { code: 'EBUSY' });
      if (von === join(alt, 'exports')) throw Object.assign(new Error('E/A-Fehler'), { code: 'EIO' });
      renameSync(von, nach);
    };
    let fehler: (Error & { rueckgaengigFehler?: RueckgaengigFehler[] }) | undefined;
    try {
      await spieleEin({ db: u.db, datenOrdner: u.datenOrdner, dbPfad: u.dbPfad, pauseMs: 1, rename }, neu, manifest.datenbankDatei, alt);
    } catch (e) {
      fehler = e as Error & { rueckgaengigFehler?: RueckgaengigFehler[] };
    }
    if (!fehler) throw new Error('spieleEin hätte werfen müssen');
    expect(fehler.message).toBe('gesperrt');
    expect(nichtsGeaendert(fehler)).toBe(false);
    expect(fehler.rueckgaengigFehler?.map((f) => f.bestandteil)).toEqual(['exports']);
    expect(fehler.rueckgaengigFehler?.[0]?.text).toContain(join(alt, 'exports'));
    // exports blieb in alt, belege ist zurückgetauscht.
    expect(existsSync(join(alt, 'exports', 'neu.txt'))).toBe(true);
    expect(readdirSync(join(u.datenOrdner, 'belege'))).toHaveLength(1);
    expect(existsSync(join(neu, 'belege'))).toBe(true);
    expect(anzahlBuchungen(u.db)).toBe(2);
  });

  it('markiert eine nicht lesbare Archiv-DB als „nichts geändert“', async () => {
    const { neu } = await gesichertUndEntpackt();
    const rename = vi.fn();
    const fehler = await spieleEin({ db: u.db, datenOrdner: u.datenOrdner, dbPfad: u.dbPfad, rename }, neu, 'fehlt.sqlite', join(u.wurzel, 'alt')).catch((e: unknown) => e);
    expect(fehler).toBeInstanceOf(Error);
    expect(nichtsGeaendert(fehler)).toBe(true);
    expect(rename).not.toHaveBeenCalled();
  });

  it('markiert einen Fehler nach dem Tausch (DB-Kopie) nicht als „nichts geändert“', async () => {
    const { neu, manifest } = await gesichertUndEntpackt();
    const fehler = await spieleEin({ db: u.db, datenOrdner: u.datenOrdner, dbPfad: join(u.wurzel, 'gibt-es-nicht', 'x.sqlite') }, neu, manifest.datenbankDatei, join(u.wurzel, 'alt')).catch((e: unknown) => e);
    expect(fehler).toBeInstanceOf(Error);
    expect(nichtsGeaendert(fehler)).toBe(false);
  });
});
