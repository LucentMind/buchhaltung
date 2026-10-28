// Prüft vor der Veröffentlichung alle Git-Objekte (Blobs aller Refs und Commit-Nachrichten) oder mit --baum die
// Arbeitsdateien auf sensible Daten: allgemeine Muster, die lokale Sperrliste und Werte aus der echten Datenbank.
// Aufruf: pnpm pruefe:veroeffentlichung [-- --baum] [--sperrliste <datei>] [--aus-datenbank <sqlite>]
//         pnpm hooks:einrichten   (pre-push-Hook, der diese Prüfung vor jedem Push ausführt)
import Database from 'better-sqlite3';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ALLGEMEINE_MUSTER, betragsMuster, finde, leseSperrliste, literalMuster, stammdatenWerte, texte, type Muster, type Treffer } from './sperrliste';

// pnpm reicht das Trennzeichen „--“ als eigenes Argument weiter; es wird ignoriert.
const args = process.argv.slice(2).filter((a) => a !== '--');
const basis = process.env['INIT_CWD'] ?? process.cwd();
const { values } = parseArgs({
  args,
  options: {
    baum: { type: 'boolean', default: false },
    sperrliste: { type: 'string' },
    'aus-datenbank': { type: 'string' },
    'hook-einrichten': { type: 'boolean', default: false },
  },
});

function git(argumente: string[], cwd: string, eingabe?: string): Buffer {
  const r = spawnSync('git', argumente, { cwd, input: eingabe, maxBuffer: 1 << 30 });
  if (r.error) throw new Error(`git konnte nicht ausgeführt werden: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`git ${argumente.join(' ')}: ${r.stderr?.toString() ?? ''}`);
  return r.stdout;
}

const wurzel = git(['rev-parse', '--show-toplevel'], basis).toString().trim();

if (values['hook-einrichten']) {
  const gitOrdner = resolve(wurzel, git(['rev-parse', '--git-common-dir'], wurzel).toString().trim());
  const pfad = join(gitOrdner, 'hooks', 'pre-push');
  writeFileSync(pfad, [
    '#!/bin/sh',
    '# Prüft vor jedem Push alle Git-Objekte auf sensible Daten (pnpm pruefe:veroeffentlichung).',
    'ARGS=""',
    '[ -f data/buchhaltung.sqlite ] && ARGS="--aus-datenbank data/buchhaltung.sqlite"',
    '[ -f .sperrliste ] || { echo "pre-push: .sperrliste fehlt; Prüfung ohne Sperrliste nicht ausreichend." >&2; exit 1; }',
    'exec pnpm --silent pruefe:veroeffentlichung -- $ARGS',
    '',
  ].join('\n'));
  chmodSync(pfad, 0o755);
  console.log(`pre-push-Hook eingerichtet: ${pfad}`);
  process.exit(0);
}

/** Salden je Konto nach jeder Buchung (über alle Jahre) und je Konto und Jahr. */
function salden(db: Database.Database): number[] {
  const vorzeichen = `CASE z.seite WHEN 'soll' THEN z.betrag_cent ELSE -z.betrag_cent END`;
  const basisSql = 'FROM buchungszeile z JOIN buchung b ON b.id = z.buchung_id JOIN konto k ON k.id = z.konto_id';
  const zeilen = db.prepare(`SELECT k.nummer AS konto, ${vorzeichen} AS c ${basisSql} ORDER BY k.nummer, b.datum, b.id`).all() as { konto: string; c: number }[];
  const werte: number[] = [];
  let konto = '';
  let summe = 0;
  for (const z of zeilen) {
    if (z.konto !== konto) {
      konto = z.konto;
      summe = 0;
    }
    summe += z.c;
    werte.push(summe);
  }
  const jahre = db.prepare(`SELECT SUM(${vorzeichen}) AS c ${basisSql} GROUP BY k.nummer, substr(b.datum, 1, 4)`).all() as { c: number }[];
  return werte.concat(jahre.map((j) => j.c));
}

function ausDatenbank(pfad: string): Muster[] {
  if (!existsSync(pfad)) {
    console.warn(`Datenbank ${pfad} fehlt; Werte daraus werden nicht geprüft.`);
    return [];
  }
  const db = new Database(pfad, { readonly: true, fileMustExist: true });
  try {
    const spalten = 'firma, strasse, handelsregisternummer, steuernummer, geschaeftsfuehrer, gesellschafter, ust_id, wirtschafts_id';
    let s: Record<string, string> | undefined;
    try {
      s = db.prepare(`SELECT ${spalten}, bundesland FROM stammdaten WHERE id = 1`).get() as Record<string, string> | undefined;
    } catch {
      // Datenbank noch vor Migration 0007: ohne Bundesland lesen, Bayern annehmen.
      s = db.prepare(`SELECT ${spalten} FROM stammdaten WHERE id = 1`).get() as Record<string, string> | undefined;
    }
    const werte = s ? stammdatenWerte(s) : [];
    const betraege = (db.prepare('SELECT betrag_cent AS c FROM buchungszeile').all() as { c: number }[])
      .concat(db.prepare('SELECT saldo_cent AS c FROM migration_ebwert').all() as { c: number }[])
      .map((r) => r.c)
      .concat(salden(db));
    return [literalMuster('Stammdaten der echten Firma', werte), betragsMuster(betraege)].filter((m): m is Muster => m !== null);
  } finally {
    db.close();
  }
}

const muster: Muster[] = [...ALLGEMEINE_MUSTER];
const sperrPfad = resolve(wurzel, values.sperrliste ?? '.sperrliste');
if (existsSync(sperrPfad)) muster.push(...leseSperrliste(readFileSync(sperrPfad, 'utf8')));
else console.warn(`Keine Sperrliste unter ${sperrPfad}; nur allgemeine Muster.`);
if (values['aus-datenbank']) muster.push(...ausDatenbank(resolve(basis, values['aus-datenbank'])));

const treffer: Treffer[] = [];
const binaer = new Set<string>();
const pruefe = (inhalt: Buffer, ort: string, pfad: string) => {
  treffer.push(...finde(pfad, `${ort} (Pfad)`, muster));
  if (inhalt.subarray(0, 8000).includes(0)) {
    binaer.add(pfad);
    return;
  }
  const [utf8, latin1] = texte(inhalt);
  treffer.push(...finde(utf8 ?? '', ort, muster));
  if (latin1 !== undefined) treffer.push(...finde(latin1, `${ort} (latin1)`, muster));
};

if (values.baum) {
  const dateien = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard'], wurzel).toString().split('\0').filter(Boolean);
  for (const d of dateien) {
    const p = join(wurzel, d);
    if (existsSync(p)) pruefe(readFileSync(p), d, d);
  }
} else {
  const objekte = git(['rev-list', '--objects', '--all'], wurzel).toString().split('\n').filter(Boolean);
  const pfade = new Map<string, string>();
  for (const z of objekte) {
    const i = z.indexOf(' ');
    if (i > 0 && !pfade.has(z.slice(0, i))) pfade.set(z.slice(0, i), z.slice(i + 1));
  }
  const ausgabe = git(['cat-file', '--batch'], wurzel, objekte.map((z) => z.split(' ')[0]).join('\n') + '\n');
  let pos = 0;
  while (pos < ausgabe.length) {
    const ende = ausgabe.indexOf(0x0a, pos);
    const [sha = '', typ = '', groesse = '0'] = ausgabe.subarray(pos, ende).toString().split(' ');
    if (typ === 'missing') {
      pos = ende + 1;
      continue;
    }
    const n = Number(groesse);
    const inhalt = ausgabe.subarray(ende + 1, ende + 1 + n);
    pos = ende + 1 + n + 1;
    if (typ === 'blob') {
      const pfad = pfade.get(sha) ?? '?';
      pruefe(inhalt, `${pfad} @${sha.slice(0, 8)}`, pfad);
    }
  }
  const allePfade = new Set(git(['log', '--all', '--format=', '--name-only', '-z'], wurzel).toString().split('\0').filter(Boolean));
  for (const pfad of allePfade) treffer.push(...finde(pfad, `${pfad} (Pfad in Historie)`, muster));
  for (const teil of git(['log', '--all', '--format=%H%x00%B%x1e'], wurzel).toString().split('\x1e')) {
    const [hash = '', text = ''] = teil.split('\0');
    if (hash.trim()) treffer.push(...finde(text, `Commit ${hash.trim().slice(0, 8)}`, muster));
  }
}

for (const t of treffer) console.log(`TREFFER ${t.ort}:${t.zeile} [${t.muster}] ${t.auszug}`);
if (binaer.size > 0) console.log(`Binärdateien (Inhalt nicht durchsucht, von Hand prüfen):\n  ${[...binaer].sort().join('\n  ')}`);
console.log(`${treffer.length} Treffer.`);
process.exitCode = treffer.length > 0 ? 1 : 0;
