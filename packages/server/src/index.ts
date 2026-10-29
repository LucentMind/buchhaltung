import { exec } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app';
import { migrate, openDb, type Db } from './db/connect';
import { DB_DATEI } from './db/datei';
import { seed } from './db/seed';

const HOST = '127.0.0.1';
const PORT = Number(process.env['BUCHHALTUNG_PORT'] ?? 3737);
const WEB_PORT = Number(process.env['BUCHHALTUNG_WEB_PORT'] ?? 5173);
const basis = process.env['INIT_CWD'] ?? process.cwd(); // pnpm startet im Paketordner; relative Pfade gelten ab dem Aufrufort
const datenOrdner = resolve(basis, process.env['BUCHHALTUNG_DATA'] ?? './data');
const dbPfad = join(datenOrdner, DB_DATEI);
const webDist = fileURLToPath(new URL('../../web/dist/', import.meta.url));

mkdirSync(join(datenOrdner, 'exports'), { recursive: true });
mkdirSync(join(datenOrdner, 'belege'), { recursive: true });
mkdirSync(join(datenOrdner, 'agent', 'arbeitsordner'), { recursive: true });
mkdirSync(join(datenOrdner, 'eingang'), { recursive: true });

/**
 * Sicherung vor dem Migrieren der DB; behält nur die 10 neuesten (Zeitstempel im Namen sortiert chronologisch).
 * Die Online-Sicherung von better-sqlite3 enthält auch den Inhalt der WAL-Datei (anders als ein bloßes Dateikopieren).
 */
async function sicherungAnlegen(db: Db, pfad: string, existierte: boolean): Promise<void> {
  if (!existierte) return;
  const stempel = new Date().toISOString().replace(/[:.]/g, '-');
  await db.backup(`${pfad}.bak-${stempel}`);
  const praefix = `${basename(pfad)}.bak-`;
  const alle = readdirSync(dirname(pfad)).filter((n) => n.startsWith(praefix)).sort();
  for (const alt of alle.slice(0, Math.max(0, alle.length - 10))) rmSync(join(dirname(pfad), alt), { force: true });
}

const dbExistierte = existsSync(dbPfad);
const db = openDb(dbPfad);
await sicherungAnlegen(db, dbPfad, dbExistierte);
const angewendet = migrate(db);
seed(db);
if (angewendet.length > 0) console.log(`Datenbank-Migrationen angewendet: ${angewendet.join(', ')}`);

const app = buildApp({ db, datenOrdner, dbPfad, webDist, port: PORT, webPort: WEB_PORT, eingangUeberwachen: true, logger: process.env['NODE_ENV'] !== 'test' });
app.dienste.sicherung?.aufraeumen();
try {
  const startpruefung = app.dienste.sicherung?.startpruefung();
  if (startpruefung && startpruefung.befunde.length > 0) console.warn(`Datenprüfung beim Start: ${startpruefung.befunde.map((b) => b.text).join('; ')}`);
} catch (e) {
  console.warn('Datenprüfung beim Start nicht möglich:', e); // darf den Start nie verhindern
}
await app.listen({ host: HOST, port: PORT });
const url = `http://${HOST}:${PORT}/`;
console.log(`Buchhaltung läuft unter ${url} (Daten: ${datenOrdner})`);

if (process.env['BUCHHALTUNG_KEIN_BROWSER'] !== '1') {
  const befehl = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(befehl, () => undefined);
}

let faehrtHerunter = false;
const herunterfahren = async () => {
  if (faehrtHerunter) return;
  faehrtHerunter = true;
  try {
    await app.close(); // beendet über den onClose-Hook auch die Assistenten-Sitzungen, bevor die DB zugeht
    await app.dienste.sicherung?.beimHerunterfahren(); // Sicherung ins Ziel, wenn seit der letzten etwas geändert wurde
    db.close();
  } catch (e) {
    console.error('Fehler beim Herunterfahren:', e);
  } finally {
    process.exit(0);
  }
};
process.on('SIGINT', herunterfahren);
process.on('SIGTERM', herunterfahren);
process.on('SIGHUP', herunterfahren); // Windows: Schließen des Konsolenfensters
