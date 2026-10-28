/**
 * Erzeugt den Taxonomie-Auszug für packages/shared/src/taxonomie aus der Shell-Excel-Datei
 * „de-gaap-ci-JJJJ-04-01-shell-fiscal-microbilg.xlsx“ von esteuer.de (steuerliche Sicht, MicroBilG).
 * Aufruf: pnpm taxonomie:auszug -- --shell <pfad.xlsx> --version 6.9 --datum 2025-04-01
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as XLSX from 'xlsx';

// pnpm 11 reicht das Trennzeichen „--“ an das Skript durch; ein führendes „--“ wird übergangen.
const argumente = process.argv.slice(2);
if (argumente[0] === '--') argumente.shift();
const { values } = parseArgs({ args: argumente, options: { shell: { type: 'string' }, version: { type: 'string' }, datum: { type: 'string' } } });
if (!values.shell || !values.version || !values.datum) throw new Error('Aufruf: --shell <pfad.xlsx> --version 6.9 --datum 2025-04-01');
if (values.version !== '6.8' && values.version !== '6.9') throw new Error('Unterstützt: 6.8, 6.9');

// Die ESM-Ausgabe von xlsx hat ohne set_fs keinen Dateizugriff; daher Puffer lesen (wie migration/excel.ts).
const wb = XLSX.read(readFileSync(values.shell), { type: 'buffer' });
const blatt = wb.Sheets[wb.SheetNames[0]!]!;
const zeilen = XLSX.utils.sheet_to_json<unknown[]>(blatt, { header: 1, defval: '' });
const kopfIndex = zeilen.findIndex((z) => z[0] === 'change type');
if (kopfIndex < 0) throw new Error('Kopfzeile „change type“ nicht gefunden');
const kopf = zeilen[kopfIndex]!.map(String);
const spalte = (name: string) => {
  const i = kopf.indexOf(name);
  if (i < 0) throw new Error(`Spalte ${name} fehlt`);
  return i;
};
const S = {
  art: spalte('change type'), abstrakt: spalte('abstract'), saldo: spalte('balance'), periode: spalte('periodType'), typ: spalte('type'),
  name: spalte('name'), teil: spalte('Berichtsteil'), vz: spalte('+/-'), ober: spalte('Rechnerisch verknüpft mit'),
  bezeichnung: spalte('standard de'), kennz: spalte('fiscalRequirement'), gkv: spalte('typeOperatingResult'),
  unzulaessig: spalte('notPermittedFor'), kst: spalte('legalFormKSt'),
};
const TEILE: Record<string, 'bilanz' | 'guv'> = { Bilanz: 'bilanz', 'Gewinn- und Verlustrechnung nach MicroBilG': 'guv' };
const KENNZ: Record<string, string> = {
  Mussfeld: 'muss', 'Mussfeld, Kontennachweis erwünscht': 'mussKontennachweis', Summenmussfeld: 'summenmuss', 'Rechnerisch notwendig, soweit vorhanden': 'rechnerisch',
};

const positionen = new Map<string, Record<string, unknown>>();
for (const z of zeilen.slice(kopfIndex + 1)) {
  // Boolean- und String-Zellen gleich behandeln: Vergleich immer über String(x).
  const w = (i: number) => String(z[i] ?? '');
  if (w(S.art) !== 'original_position') continue;
  const teil = TEILE[w(S.teil)];
  if (!teil || w(S.kst) !== 'true' || w(S.gkv) === 'UKV' || w(S.unzulaessig) === 'steuerlich') continue;
  if (w(S.abstrakt) === 'true' || w(S.typ) !== 'xbrli:monetaryItemType') continue;
  const name = w(S.name);
  // Ein Element kann in mehreren Berichtsteilen stehen; der erste Treffer gewinnt.
  if (positionen.has(name)) continue;
  const ober = /Oberposition \(([^)]+)\)/.exec(w(S.ober));
  positionen.set(name, {
    name, bezeichnung: w(S.bezeichnung), teil, oberposition: ober ? ober[1] : null, gewicht: w(S.vz) === '-' ? -1 : 1,
    saldo: w(S.saldo) === 'credit' ? 'credit' : 'debit', periode: w(S.periode) === 'instant' ? 'instant' : 'duration', kennzeichen: KENNZ[w(S.kennz)] ?? null,
  });
}
// Oberpositionen, die nicht im Auszug liegen (abstrakt oder herausgefiltert), werden zu Wurzeln.
let verwaist = 0;
for (const p of positionen.values()) {
  if (p['oberposition'] && !positionen.has(String(p['oberposition']))) {
    p['oberposition'] = null;
    verwaist++;
  }
}
const kurz = values.version.replace('.', '_');
const ziel = fileURLToPath(new URL(`../../shared/src/taxonomie/v${kurz}.ts`, import.meta.url));
const text = [
  `// Generiert von packages/server/scripts/taxonomie-auszug.ts aus ${values.shell.split(/[\\/]/).pop()}; nicht von Hand ändern.`,
  `import type { TaxonomieAuszug, TaxonomiePosition } from './typen';`,
  '',
  '// Jede Zeile einzeln typisieren; ein Array aus über 1.000 Objektliteralen sprengt sonst tsc (TS2590).',
  'const p = (position: TaxonomiePosition): TaxonomiePosition => position;',
  '',
  `export const TAXONOMIE_${kurz}: TaxonomieAuszug = {`,
  `  version: '${values.version}',`,
  `  datum: '${values.datum}',`,
  '  positionen: [',
  ...[...positionen.values()].map((p) => `    p(${JSON.stringify(p)}),`),
  '  ],',
  '};',
  '',
].join('\n');
writeFileSync(ziel, text);
console.log(`${positionen.size} Positionen nach ${ziel} geschrieben (${verwaist} Oberpositionen außerhalb des Auszugs).`);
