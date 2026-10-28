// Legt den Demo-Datensatz der Muster GmbH in einem eigenen Datenordner an.
// Aufruf: pnpm demo [-- <ordner>] [--ersetzen]   (Standard ./data-demo; danach BUCHHALTUNG_DATA=./data-demo pnpm start)
import Database from 'better-sqlite3';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildApp } from '../src/app';
import { migrate, openDb } from '../src/db/connect';
import { DB_DATEI } from '../src/db/datei';
import { seed } from '../src/db/seed';
import { DEMO_JETZT, erzeugeDemo } from '../src/demo/demodaten';
import { darfErsetzen } from './demoPruefung';
import { istGleicherOrdner } from './datenkopiePruefung';

const args = process.argv.slice(2).filter((a) => a !== '--');
const basis = process.env['INIT_CWD'] ?? process.cwd();
const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { ersetzen: { type: 'boolean', default: false } } });
const ordner = resolve(basis, positionals[0] ?? './data-demo');
const pfad = join(ordner, DB_DATEI);

// Die echte Buchhaltung (./data) wird nie überschrieben, solange BUCHHALTUNG_DATA nicht ausdrücklich gesetzt ist.
if (process.env['BUCHHALTUNG_DATA'] === undefined && istGleicherOrdner(ordner, resolve(basis, './data'))) {
  console.error(`${ordner} ist der Ordner der echten Buchhaltung. Abbruch.`);
  process.exit(1);
}

if (existsSync(pfad)) {
  if (!values.ersetzen) {
    console.error(`${pfad} existiert schon. Mit --ersetzen neu anlegen.`);
    process.exit(1);
  }
  let firma: string | null;
  let buchungen = 0;
  try {
    const vorhanden = new Database(pfad, { readonly: true, fileMustExist: true });
    try {
      const zeile = vorhanden.prepare('SELECT firma FROM stammdaten WHERE id = 1').get() as { firma: string } | undefined;
      firma = zeile?.firma ?? null;
      buchungen = (vorhanden.prepare('SELECT COUNT(*) AS n FROM buchung').get() as { n: number }).n;
    } finally {
      vorhanden.close();
    }
  } catch (fehler) {
    console.error(`${pfad} lässt sich nicht als Buchhaltung lesen (${fehler instanceof Error ? fehler.message : String(fehler)}). Abbruch.`);
    process.exit(1);
  }
  if (!darfErsetzen(firma, buchungen)) {
    console.error(`${pfad} enthält ${firma === null ? 'keine Stammdaten' : `die Buchhaltung „${firma}“`}, nicht den Demo-Datensatz. Abbruch.`);
    process.exit(1);
  }
  for (const unter of ['belege', 'exports', 'agent']) rmSync(join(ordner, unter), { recursive: true, force: true });
  for (const endung of ['', '-wal', '-shm']) rmSync(`${pfad}${endung}`, { force: true });
}
for (const unter of ['exports', 'belege', join('agent', 'arbeitsordner')]) mkdirSync(join(ordner, unter), { recursive: true });
const db = openDb(pfad);
try {
  migrate(db);
  seed(db);
  const app = buildApp({ db, datenOrdner: ordner, jetzt: () => DEMO_JETZT, logger: false });
  await app.ready();
  const { buchungen } = await erzeugeDemo(app, db);
  await app.close();
  console.log(`Demo-Datensatz mit ${buchungen} Buchungen in ${ordner}. Start: BUCHHALTUNG_DATA=${ordner} pnpm start`);
} catch (fehler) {
  console.error(fehler);
  console.error('Halbfertigen Datensatz mit --ersetzen neu anlegen.');
  process.exitCode = 1;
} finally {
  db.close();
}
