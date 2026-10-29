import type { Manifest, SicherungAnlass, SicherungBefund } from '@buchhaltung/shared';
import Database from 'better-sqlite3';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from '../db/connect';
import { leseKennzahlen, sammleDateien, schreibeArchiv, type Kennzahlen } from './archiv';
import { stempel } from './namen';
import { pruefeBelegdateien, pruefeDatenbank } from './pruefung';
import { umbenennen } from './wiederherstellen';

export const APP_VERSION = (JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')) as { version: string }).version;

export interface SicherungsKontext {
  db: Db;
  datenOrdner: string;
  /** Dateiname der DB im Archiv, z. B. `buchhaltung.sqlite`. */
  dbDatei: string;
  jetzt: () => number;
}

/** Schnappschuss als Einzeldatei ohne WAL umstellen, prüfen und Kennzahlen lesen. */
function pruefeSchnappschuss(pfad: string, belegOrdner: string): { befunde: SicherungBefund[]; kennzahlen: Kennzahlen } {
  const s = new Database(pfad);
  try {
    s.pragma('journal_mode = DELETE');
    return { befunde: [...pruefeDatenbank(s, 'voll'), ...pruefeBelegdateien(s, belegOrdner, 'voll')], kennzahlen: leseKennzahlen(s) };
  } finally {
    s.close();
  }
}

/**
 * Schreibt eine vollständige Sicherung nach `zielDatei`. Der DB-Schnappschuss kommt aus der Online-Sicherung
 * (enthält die WAL); das ZIP entsteht unter `.<name>.tmp` und wird am Ende umbenannt, damit im Ziel nie ein
 * halbes Archiv unter gültigem Namen liegt. Befunde der Prüfung verhindern die Sicherung nicht.
 */
export async function erstelleArchiv(k: SicherungsKontext, zielDatei: string, anlass: SicherungAnlass): Promise<Manifest> {
  const beginn = k.jetzt();
  const temp = join(k.datenOrdner, '.sicherung-tmp', `${stempel(beginn)}-${randomBytes(3).toString('hex')}`);
  const tmpZiel = join(dirname(zielDatei), `.${basename(zielDatei)}.tmp`);
  mkdirSync(temp, { recursive: true });
  try {
    const schnappschuss = join(temp, k.dbDatei);
    await k.db.backup(schnappschuss);
    const { befunde, kennzahlen } = pruefeSchnappschuss(schnappschuss, join(k.datenOrdner, 'belege'));
    const { schemaVersion, seitengroesse, ...stand } = kennzahlen;
    const manifest = await schreibeArchiv(tmpZiel, { datei: k.dbDatei, quelle: schnappschuss }, sammleDateien(k.datenOrdner), {
      format: 1,
      erstellt: new Date(beginn).toISOString(),
      anlass,
      appVersion: APP_VERSION,
      schemaVersion,
      seitengroesse,
      ...stand,
      pruefung: { ok: !befunde.some((b) => b.schwere === 'fehler'), befunde },
    });
    // Mit Wiederholung: Synchronisierungsdienste und Virenscanner sperren eine frische Datei oft kurz.
    await umbenennen(tmpZiel, zielDatei);
    return manifest;
  } catch (e) {
    rmSync(tmpZiel, { force: true });
    throw e;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const PRAEFIX = { vor_wiederherstellung: 'vor-wiederherstellung', vor_import_ersetzen: 'vor-import-ersetzen' } as const;
export type SicherheitsAnlass = keyof typeof PRAEFIX;

/** Sicherheitssicherung vor riskanten Schritten in `<daten>/sicherungen/`; wird nie automatisch gelöscht. */
export async function sicherheitssicherungAnlegen(k: SicherungsKontext, anlass: SicherheitsAnlass): Promise<{ relativ: string; manifest: Manifest }> {
  const ordner = join(k.datenOrdner, 'sicherungen');
  mkdirSync(ordner, { recursive: true });
  const basis = `${PRAEFIX[anlass]}-${stempel(k.jetzt())}`;
  let name = `${basis}.zip`;
  for (let nr = 2; existsSync(join(ordner, name)); nr++) name = `${basis}-${nr}.zip`;
  const manifest = await erstelleArchiv(k, join(ordner, name), anlass);
  return { relativ: `sicherungen/${name}`, manifest };
}
