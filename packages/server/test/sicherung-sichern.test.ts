import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hoechsteMigration } from '../src/db/connect';
import { DB_DATEI } from '../src/db/datei';
import { entpacke } from '../src/sicherung/archiv';
import { erstelleArchiv, sicherheitssicherungAnlegen, type SicherungsKontext } from '../src/sicherung/sichern';
import { MUSTER_STAMMDATEN } from './helfer';
import { buche, haengeAn, PDF, umgebung, type Umgebung } from './sicherungHelfer';

/** Haken für renameSync des Produktivcodes (ESM-Import von node:fs); null = unverändert. */
const umbenennenHaken = vi.hoisted(() => ({ vorher: null as ((von: string, nach: string) => void) | null }));
vi.mock('node:fs', async (importOriginal) => {
  const echt = await importOriginal<typeof import('node:fs')>();
  const renameSync: typeof echt.renameSync = (von, nach) => {
    umbenennenHaken.vorher?.(String(von), String(nach));
    echt.renameSync(von, nach);
  };
  return { ...echt, renameSync };
});

let u: Umgebung;
let k: SicherungsKontext;
beforeEach(async () => {
  u = await umgebung();
  k = { db: u.db, datenOrdner: u.datenOrdner, dbDatei: DB_DATEI, jetzt: () => u.uhr.ms };
});
afterEach(async () => {
  umbenennenHaken.vorher = null;
  await u.aufraeumen();
});

describe('Sicherung erstellen', () => {
  it('schreibt das Archiv mit Kennzahlen und räumt auf', async () => {
    await haengeAn(u.app, await buche(u.app));
    const ziel = join(u.zielOrdner, 'buchhaltung-2026-10-28T180311.zip');
    const m = await erstelleArchiv(k, ziel, 'manuell');
    expect(readdirSync(u.zielOrdner)).toEqual(['buchhaltung-2026-10-28T180311.zip']);
    expect(readdirSync(join(u.datenOrdner, '.sicherung-tmp'))).toEqual([]);
    expect(m).toMatchObject({ format: 1, anlass: 'manuell', erstellt: '2026-10-28T17:03:11.000Z', datenbankDatei: DB_DATEI, schemaVersion: hoechsteMigration(), firma: MUSTER_STAMMDATEN.firma, belege: 1, pruefung: { ok: true, befunde: [] } });
    expect(m.jahre.find((j) => j.jahr === 2026)?.buchungen).toBe(1);
    const sha = createHash('sha256').update(PDF).digest('hex');
    expect(m.dateien.map((d) => d.pfad)).toEqual([DB_DATEI, `belege/${sha}.pdf`]);
  });

  it('legt die DB im Archiv als Einzeldatei ohne WAL ab', async () => {
    const ziel = join(u.zielOrdner, 'a.zip');
    await erstelleArchiv(k, ziel, 'manuell');
    const aus = join(u.wurzel, 'aus');
    await entpacke(ziel, aus);
    const d = new Database(join(aus, DB_DATEI), { readonly: true });
    try {
      expect(d.pragma('journal_mode', { simple: true })).toBe('delete');
    } finally {
      d.close();
    }
  });

  it('lässt Gerätedateien, Start-Backups und fremde Dateien weg', async () => {
    writeFileSync(join(u.datenOrdner, 'sicherung.json'), '{}');
    writeFileSync(join(u.datenOrdner, `${DB_DATEI}.bak-2026`), 'alt');
    writeFileSync(join(u.datenOrdner, 'Buchungsarchiv.vor-x.xls'), 'fremd');
    mkdirSync(join(u.datenOrdner, 'sicherungen'));
    writeFileSync(join(u.datenOrdner, 'sicherungen', 'alt.zip'), 'x');
    const m = await erstelleArchiv(k, join(u.zielOrdner, 'b.zip'), 'manuell');
    expect(m.dateien.map((d) => d.pfad)).toEqual([DB_DATEI]);
  });

  it('sichert trotz Befund und vermerkt ihn', async () => {
    await haengeAn(u.app, await buche(u.app));
    for (const f of readdirSync(join(u.datenOrdner, 'belege'))) rmSync(join(u.datenOrdner, 'belege', f));
    const m = await erstelleArchiv(k, join(u.zielOrdner, 'c.zip'), 'manuell');
    expect(m.pruefung.ok).toBe(false);
    expect(m.pruefung.befunde.map((b) => b.code)).toEqual(['BELEGDATEI_FEHLT']);
  });

  it('hinterlässt bei Fehler keine Reste', async () => {
    await expect(erstelleArchiv(k, join(u.wurzel, 'gibt-es-nicht', 'd.zip'), 'manuell')).rejects.toThrow();
    expect(readdirSync(join(u.datenOrdner, '.sicherung-tmp'))).toEqual([]);
  });

  it('wiederholt das abschließende Umbenennen, wenn die Temp-Datei kurz gesperrt ist', async () => {
    const ziel = join(u.zielOrdner, 'e.zip');
    let sperren = 2;
    umbenennenHaken.vorher = (_von, nach) => {
      if (nach === ziel && sperren-- > 0) throw Object.assign(new Error('gesperrt'), { code: 'EBUSY' });
    };
    await erstelleArchiv(k, ziel, 'manuell');
    expect(sperren).toBe(-1);
    expect(readdirSync(u.zielOrdner)).toEqual(['e.zip']);
  });

  it('legt Sicherheitssicherungen lokal an und nummeriert in derselben Sekunde', async () => {
    const a = await sicherheitssicherungAnlegen(k, 'vor_import_ersetzen');
    const b = await sicherheitssicherungAnlegen(k, 'vor_import_ersetzen');
    expect(a.relativ).toBe('sicherungen/vor-import-ersetzen-2026-10-28T180311.zip');
    expect(b.relativ).toBe('sicherungen/vor-import-ersetzen-2026-10-28T180311-2.zip');
    expect(a.manifest.anlass).toBe('vor_import_ersetzen');
    expect(existsSync(join(u.datenOrdner, ...b.relativ.split('/')))).toBe(true);
  });
});
