import type { Manifest, SicherungBefund } from '@buchhaltung/shared';
import Database from 'better-sqlite3';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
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
const MAX_PAUSE_MS = 2000;

/**
 * Umbenennen mit Wiederholung: unter Windows sperrt eine geöffnete Datei (Virenscanner, Indexdienst) ihren Ordner
 * kurzzeitig. Standard: 8 Versuche, Pause ab 100 ms verdoppelnd, höchstens 2 s, zusammen gut 7 s.
 */
export async function umbenennen(
  von: string,
  nach: string,
  opt: { versuche?: number; pauseMs?: number; rename?: (von: string, nach: string) => void; warte?: (ms: number) => Promise<unknown> } = {},
): Promise<void> {
  const { versuche = 8, pauseMs = 100, rename = renameSync, warte = pause } = opt;
  for (let i = 1, ms = pauseMs; ; i++, ms = Math.min(ms * 2, MAX_PAUSE_MS)) {
    try {
      rename(von, nach);
      return;
    } catch (e) {
      if (i >= versuche || !SPERRCODES.has((e as NodeJS.ErrnoException).code ?? '')) throw e;
      await warte(ms);
    }
  }
}

/** Markiert einen Fehler, bei dem nachweislich nichts geändert wurde (Eigenschaft `nichtsGeaendert`). */
function unveraendert(e: unknown): Error {
  return Object.assign(e instanceof Error ? e : new Error(String(e)), { nichtsGeaendert: true });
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

/** Ein Bestandteil, der beim Zurücktauschen nicht wiederhergestellt werden konnte; seine Daten liegen dann noch in `alt` bzw. `neu`. */
export interface RueckgaengigFehler {
  bestandteil: string;
  text: string;
  fehler: unknown;
}

/**
 * Spielt eine entpackte Sicherung ein. Erst werden die Ordner getauscht (der bisherige Stand wandert nach `alt`;
 * `alt` muss neu sein, ein vorhandenes bricht vor jeder Änderung ab). Scheitert ein Tausch, wird jeder Bestandteil
 * für sich zurückgetauscht, aber nur, was in diesem Lauf wirklich verschoben wurde. Geworfen wird der ursprüngliche
 * Fehler, bei nicht zurückgekehrten Bestandteilen mit der Eigenschaft `rueckgaengigFehler` (Liste von
 * `RueckgaengigFehler`). Dann kopiert die Online-Sicherung die Archiv-DB in die laufende Datei, in einer Transaktion;
 * die offene Verbindung sieht danach den neuen Inhalt. Zum Schluss migrate und seed. Die Archiv-DB wird vor dem
 * Tausch geöffnet, damit eine unbrauchbare Datei vor jeder Änderung auffällt. Scheitert die DB-Kopie oder die
 * Migration, tauscht diese Funktion nicht zurück: Das übernimmt der Aufrufer mit der Sicherheitssicherung.
 * Fehler, bei denen nachweislich nichts geändert wurde (Ablageordner vorhanden, Archiv-DB nicht lesbar, Tausch
 * vollständig zurückgetauscht), tragen `nichtsGeaendert: true`; dann braucht es keinen Rückfall.
 */
export async function spieleEin(k: Einspielen, neu: string, dbDatei: string, alt: string): Promise<void> {
  if (existsSync(alt)) throw unveraendert(new Error(`Der Ablageordner ${alt} existiert bereits`));
  const opt = { pauseMs: k.pauseMs, rename: k.rename };
  const pfade = (b: string) => ({ ziel: join(k.datenOrdner, ...b.split('/')), quelle: join(neu, ...b.split('/')), ablage: join(alt, ...b.split('/')) });
  let quelleDb: Database.Database;
  try {
    quelleDb = new Database(join(neu, dbDatei), { readonly: true });
  } catch (e) {
    throw unveraendert(e);
  }
  try {
    // Je Bestandteil: was in diesem Lauf tatsächlich verschoben wurde.
    const stand = new Map<string, { abgelegt: boolean; eingesetzt: boolean }>();
    try {
      for (const b of BESTANDTEILE) {
        const { ziel, quelle, ablage } = pfade(b);
        const s = { abgelegt: false, eingesetzt: false };
        stand.set(b, s);
        mkdirSync(quelle, { recursive: true });
        mkdirSync(dirname(ablage), { recursive: true });
        mkdirSync(dirname(ziel), { recursive: true });
        if (existsSync(ziel)) {
          await umbenennen(ziel, ablage, opt);
          s.abgelegt = true;
        }
        await umbenennen(quelle, ziel, opt);
        s.eingesetzt = true;
      }
    } catch (e) {
      const offen: RueckgaengigFehler[] = [];
      for (const [b, s] of [...stand].reverse()) {
        const { ziel, quelle, ablage } = pfade(b);
        try {
          if (s.eingesetzt) await umbenennen(ziel, quelle, opt);
          if (s.abgelegt) await umbenennen(ablage, ziel, opt);
        } catch (re) {
          offen.push({ bestandteil: b, fehler: re, text: `${b} konnte nicht zurückgetauscht werden (${(re as Error).message}); der Stand liegt noch in ${ablage} bzw. ${quelle}.` });
        }
      }
      // Alles zurückgetauscht und die DB noch nicht angefasst: Es wurde nichts geändert.
      if (offen.length === 0) throw unveraendert(e);
      if (e instanceof Error) Object.assign(e, { rueckgaengigFehler: offen });
      throw e;
    }
    await quelleDb.backup(k.dbPfad);
  } finally {
    quelleDb.close();
  }
  migrate(k.db);
  seed(k.db);
}
