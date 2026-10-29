import Database from 'better-sqlite3';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Db = Database.Database;

const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));

export function openDb(pfad: string): Db {
  const db = new Database(pfad);
  if (pfad !== ':memory:') db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}

/** Wendet alle noch nicht angewendeten SQL-Dateien `NNNN_name.sql` in Reihenfolge an. */
export function migrate(db: Db, migrationsDir: string = MIGRATIONS_DIR): number[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_version (
    version INTEGER PRIMARY KEY,
    angewendet_am TEXT NOT NULL
  )`);
  const vorhanden = new Set(
    (db.prepare('SELECT version FROM schema_version').all() as { version: number }[]).map((r) => r.version),
  );
  const angewendet: number[] = [];
  const dateien = readdirSync(migrationsDir)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort();
  for (const datei of dateien) {
    const version = Number(datei.slice(0, 4));
    if (vorhanden.has(version)) continue;
    const sql = readFileSync(join(migrationsDir, datei), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_version (version, angewendet_am) VALUES (?, ?)').run(version, new Date().toISOString());
    })();
    angewendet.push(version);
  }
  return angewendet;
}

/** Höchste Versionsnummer der mitgelieferten Migrationen; Sicherungen mit höherer Schema-Version stammen aus einer neueren Programmversion. */
export function hoechsteMigration(migrationsDir: string = MIGRATIONS_DIR): number {
  return Math.max(0, ...readdirSync(migrationsDir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).map((f) => Number(f.slice(0, 4))));
}
