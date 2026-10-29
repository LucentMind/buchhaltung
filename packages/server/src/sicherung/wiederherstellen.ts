import type { Manifest, SicherungBefund } from '@buchhaltung/shared';
import Database from 'better-sqlite3';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as warte } from 'node:timers/promises';
import { hoechsteMigration, migrate, type Db } from '../db/connect';
import { seed } from '../db/seed';
import { BESTANDTEILE, leseKennzahlen } from './archiv';
import { pruefeDatenbank } from './pruefung';

/**
 * Prüft die DB einer entpackten Sicherung gegen die laufende: beschädigt, neuere Schema-Version oder andere
 * Seitengröße sperren das Einspielen. Fremdschlüssel-Befunde und Befunde aus dem Manifest sperren nicht.
 */
export function pruefeEntpackt(neu: string, manifest: Manifest, live: Db): { befunde: SicherungBefund[]; sperrgrund: string | null } {
  let adb: Database.Database;
  try {
    adb = new Database(join(neu, manifest.datenbankDatei), { readonly: true });
  } catch (e) {
    // Keine SQLite-Datei: schon das Öffnen scheitert.
    return { befunde: [{ code: 'DB_INTEGRITAET', schwere: 'fehler', text: `Datenbank beschädigt: ${(e as Error).message}` }, ...manifest.pruefung.befunde], sperrgrund: 'Die Datenbank in der Sicherung ist beschädigt.' };
  }
  try {
    const befunde = pruefeDatenbank(adb, 'voll');
    let sperrgrund: string | null = null;
    if (befunde.some((b) => b.code === 'DB_INTEGRITAET')) {
      sperrgrund = 'Die Datenbank in der Sicherung ist beschädigt.';
    } else {
      const k = leseKennzahlen(adb);
      const seitengroesse = live.pragma('page_size', { simple: true }) as number;
      if (k.schemaVersion > hoechsteMigration()) sperrgrund = 'Die Sicherung stammt aus einer neueren Programmversion; erst das Programm aktualisieren.';
      else if (k.seitengroesse !== seitengroesse) sperrgrund = `Seitengröße der Sicherung (${k.seitengroesse}) weicht von der laufenden Datenbank (${seitengroesse}) ab.`;
    }
    return { befunde: [...befunde, ...manifest.pruefung.befunde], sperrgrund };
  } finally {
    adb.close();
  }
}

const SPERRCODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** Umbenennen mit Wiederholung: unter Windows sperrt eine geöffnete Datei ihren Ordner kurzzeitig. */
export async function umbenennen(von: string, nach: string, opt: { versuche?: number; pauseMs?: number; rename?: (von: string, nach: string) => void } = {}): Promise<void> {
  const { versuche = 5, pauseMs = 200, rename = renameSync } = opt;
  for (let i = 1; ; i++) {
    try {
      rename(von, nach);
      return;
    } catch (e) {
      if (i >= versuche || !SPERRCODES.has((e as NodeJS.ErrnoException).code ?? '')) throw e;
      await warte(pauseMs);
    }
  }
}

export interface Einspielen {
  db: Db;
  datenOrdner: string;
  dbPfad: string;
  /** Nur für Tests. */
  pauseMs?: number;
  /** Nur für Tests. */
  rename?: (von: string, nach: string) => void;
}

/**
 * Spielt eine entpackte Sicherung ein. Erst werden die Ordner getauscht (der bisherige Stand wandert nach `alt`;
 * scheitert ein Tausch, wird zurückgetauscht). Dann kopiert die Online-Sicherung die Archiv-DB in die laufende
 * Datei, in einer Transaktion; die offene Verbindung sieht danach den neuen Inhalt. Zum Schluss migrate und seed.
 * Scheitert die DB-Kopie oder die Migration, tauscht diese Funktion nicht zurück: Das übernimmt der Aufrufer
 * mit der Sicherheitssicherung.
 */
export async function spieleEin(k: Einspielen, neu: string, dbDatei: string, alt: string): Promise<void> {
  const opt = { pauseMs: k.pauseMs, rename: k.rename };
  const pfade = (b: string) => ({ ziel: join(k.datenOrdner, ...b.split('/')), quelle: join(neu, ...b.split('/')), ablage: join(alt, ...b.split('/')) });
  const getauscht: string[] = [];
  try {
    for (const b of BESTANDTEILE) {
      const { ziel, quelle, ablage } = pfade(b);
      mkdirSync(quelle, { recursive: true });
      mkdirSync(dirname(ablage), { recursive: true });
      mkdirSync(dirname(ziel), { recursive: true });
      getauscht.push(b);
      if (existsSync(ziel)) await umbenennen(ziel, ablage, opt);
      await umbenennen(quelle, ziel, opt);
    }
  } catch (e) {
    for (const b of getauscht.reverse()) {
      const { ziel, quelle, ablage } = pfade(b);
      if (existsSync(ziel) && !existsSync(quelle)) await umbenennen(ziel, quelle, opt);
      if (existsSync(ablage)) await umbenennen(ablage, ziel, opt);
    }
    throw e;
  }
  const quelle = new Database(join(neu, dbDatei), { readonly: true });
  try {
    await quelle.backup(k.dbPfad);
  } finally {
    quelle.close();
  }
  migrate(k.db);
  seed(k.db);
}
