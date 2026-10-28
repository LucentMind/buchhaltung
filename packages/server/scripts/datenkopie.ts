// Erzeugt eine konsistente Kopie der Datenbank (Online-Sicherung, enthält die WAL) plus belege/ und exports/
// für eine Prüfumgebung. Aufruf: pnpm ui:kopie -- <zielordner> [quellordner]
import Database from 'better-sqlite3';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DB_DATEI } from '../src/db/datei';
import { istGleicherOrdner } from './datenkopiePruefung';

const basis = process.env['INIT_CWD'] ?? process.cwd();
// pnpm reicht das Trennzeichen „--“ aus `pnpm ui:kopie -- …` als eigenes Argument weiter; es wird ignoriert.
const [ziel, quellArg] = process.argv.slice(2).filter((a) => a !== '--');
if (!ziel) {
  console.error('Aufruf: pnpm ui:kopie -- <zielordner> [quellordner]');
  process.exit(1);
}
const zielOrdner = resolve(basis, ziel);
const quellOrdner = resolve(basis, quellArg ?? process.env['BUCHHALTUNG_DATA'] ?? './data');
if (istGleicherOrdner(zielOrdner, quellOrdner)) {
  console.error(`Zielordner und Quellordner sind derselbe (${quellOrdner}); die Kopie würde die Quelle überschreiben. Abbruch.`);
  process.exit(1);
}
mkdirSync(zielOrdner, { recursive: true });
const quelle = new Database(join(quellOrdner, DB_DATEI), { readonly: true, fileMustExist: true });
await quelle.backup(join(zielOrdner, DB_DATEI));
quelle.close();
for (const unter of ['belege', 'exports']) {
  if (existsSync(join(quellOrdner, unter))) cpSync(join(quellOrdner, unter), join(zielOrdner, unter), { recursive: true });
}
console.log(`Kopie von ${quellOrdner} liegt in ${zielOrdner}`);
