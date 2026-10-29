import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { migrate, openDb } from '../db/connect';
import { seed } from '../db/seed';
import { leseArchiv } from '../migration/excel';
import { berichtAlsMarkdown, importiereArchiv } from '../migration/import';
import { DB_DATEI } from '../db/datei';
import { sicherheitssicherungAnlegen } from '../sicherung/sichern';

// pnpm reicht das Trennzeichen „--“ bei `pnpm --filter … migrate -- …` mit durch; Argumente ab dem Aufrufort auflösen.
const args = process.argv.slice(2);
if (args[0] === '--') args.shift();
const basis = process.env['INIT_CWD'] ?? process.cwd();

const { values } = parseArgs({
  args,
  options: {
    datei: { type: 'string' },
    ersetzen: { type: 'boolean', default: false },
    daten: { type: 'string', default: process.env['BUCHHALTUNG_DATA'] ?? './data' },
  },
});
if (!values.datei) {
  console.error('Aufruf: pnpm migrate -- --datei archiv.xls [--ersetzen] [--daten ./data]');
  process.exit(2);
}
const datenOrdner = resolve(basis, values.daten!);
mkdirSync(join(datenOrdner, 'exports'), { recursive: true });
const db = openDb(join(datenOrdner, DB_DATEI));
migrate(db);
seed(db);
// Erst die Datei lesen, dann sichern: eine kaputte Datei hinterlässt keine überflüssige Sicherheitssicherung.
const archiv = leseArchiv(resolve(basis, values.datei));
if (values.ersetzen) {
  // Ersetzen löscht alle Buchungen: vorher eine Sicherheitssicherung; scheitert sie, bricht der Aufruf ab.
  const { relativ } = await sicherheitssicherungAnlegen({ db, datenOrdner, dbDatei: DB_DATEI, jetzt: Date.now }, 'vor_import_ersetzen');
  console.log(`Sicherheitssicherung: ${join(datenOrdner, relativ)}`);
}
const bericht = importiereArchiv(db, archiv, { ersetzen: values.ersetzen });
const md = berichtAlsMarkdown(bericht);
writeFileSync(join(datenOrdner, 'exports', 'import-bericht.md'), md, 'utf8');
console.log(md);
db.close();
