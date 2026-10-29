/**
 * Erzeugt Beispielrechnungen und prüft sie mit dem KoSIT-Validator (XRechnung-Konfiguration) und veraPDF, wenn
 * Java und die Programme unter tools/ liegen:
 *   tools/kosit/validator-*-standalone.jar, tools/kosit/xrechnung-config/scenarios.xml, tools/verapdf/verapdf(.bat)
 * Ohne diese Programme meldet es ausdrücklich, dass nichts geprüft wurde.
 */
import type { Rechnungsdaten } from '@buchhaltung/shared';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { erzeugeCii } from '../src/export/cii';
import { rechnungPdf } from '../src/export/rechnungPdf';

const wurzel = resolve(import.meta.dirname, '../../..');
const tools = join(wurzel, 'tools');
const ziel = mkdtempSync(join(tmpdir(), 'erechnung-'));

const basis: Rechnungsdaten = {
  art: 'rechnung', nummer: 'R-99999', bezugNummer: null, bezugDatum: null, rechnungsdatum: '2026-11-02', leistungVon: '2026-10-01', leistungBis: '2026-10-31', faelligAm: '2026-11-16',
  betreff: 'Prüfrechnung', kopftext: '', fusstext: '', zahlungstext: 'Zahlbar bis 16.11.2026.', preisart: 'netto', format: 'zugferd', kaeuferreferenz: '04011000-12345-67', versteuerung: 'ist',
  absender: { firma: 'Muster GmbH', strasse: 'Musterstr.', hausnummer: '1', plz: '80331', ort: 'München', steuernummer: '143/123/45678', ustId: 'DE123456789', registergericht: 'Amtsgericht München', handelsregisternummer: 'HRB 1', geschaeftsfuehrer: 'Max Muster', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', bank: 'Commerzbank', kontaktName: 'Max Muster', email: 'rechnung@muster.de', telefon: '089 1', website: '' },
  kunde: { nummer: 'K-00001', typ: 'unternehmen', name: 'Kunde GmbH', zusatz: '', ansprechpartner: '', strasse: 'Weg', hausnummer: '2', plz: '10115', ort: 'Berlin', email: 'ap@kunde.de', ustId: 'DE987654321' },
  positionen: [{ pos: 1, artikelId: null, text: 'Entwicklung', mengeMilli: 1000, einheit: 'C62', preisCent: 130_000, steuersatz: 19, befreiungsgrund: '', erloeskonto: '8400', nettoPreisCent: 130_000, nettoCent: 130_000, bruttoEingabeCent: null }],
  steuer: [{ satz: 19, nettoCent: 130_000, steuerCent: 24_700, befreiungsgrund: '' }], nettoCent: 130_000, steuerCent: 24_700, bruttoCent: 154_700,
};

const xr = { ...basis, format: 'xrechnung' as const };
writeFileSync(join(ziel, 'xrechnung.xml'), erzeugeCii(xr));
writeFileSync(join(ziel, 'zugferd.pdf'), await rechnungPdf(basis, { erstellt: new Date(), xml: erzeugeCii(basis) }));
console.log(`Beispieldateien: ${ziel}`);

/** Hauptversion aus der Ausgabe von `java -version` (1.8.0_x gilt als 8); null, wenn Java fehlt oder die Ausgabe unlesbar ist. */
function javaVersion(): number | null {
  const r = spawnSync('java', ['-version'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) return null;
  const m = /version "(\d+)(?:\.(\d+))?/.exec(r.stderr || r.stdout);
  if (!m) return null;
  return m[1] === '1' ? Number(m[2]) : Number(m[1]);
}

const javaHaupt = javaVersion();
/** Grund, warum Java-Programme nicht laufen können, sonst null. */
const javaMangel = javaHaupt === null ? 'Java nicht gefunden' : javaHaupt < 11 ? `Java 11 oder neuer nötig, gefunden ${javaHaupt <= 8 ? `1.${javaHaupt}` : javaHaupt}` : null;
let geprueft = 0;

function kosit(): void {
  const jar = existsSync(join(tools, 'kosit')) ? readdirSync(join(tools, 'kosit')).find((f) => f.endsWith('-standalone.jar')) : undefined;
  const konfig = join(tools, 'kosit', 'xrechnung-config');
  if (!jar || !existsSync(join(konfig, 'scenarios.xml'))) return void console.log('KoSIT: nicht geprüft (tools/kosit mit Validator-JAR und xrechnung-config/scenarios.xml fehlt)');
  if (javaMangel) return void console.log(`KoSIT: nicht geprüft (${javaMangel})`);
  const r = spawnSync('java', ['-jar', join(tools, 'kosit', jar), '-s', join(konfig, 'scenarios.xml'), '-r', konfig, '-o', ziel, join(ziel, 'xrechnung.xml')], { stdio: 'inherit' });
  if (r.error || r.status === null) return void console.log(`KoSIT: nicht geprüft (Start fehlgeschlagen: ${r.error?.message ?? 'abgebrochen'})`);
  geprueft++;
  console.log(r.status === 0 ? 'KoSIT: XRechnung gültig' : 'KoSIT: XRechnung UNGÜLTIG');
  if (r.status !== 0) process.exitCode = 1;
}

function veraPdf(): void {
  const windows = process.platform === 'win32';
  const programm = (windows ? ['verapdf.bat', 'verapdf'] : ['verapdf', 'verapdf.bat']).map((n) => join(tools, 'verapdf', n)).find(existsSync);
  if (!programm) return void console.log('veraPDF: nicht geprüft (tools/verapdf/verapdf fehlt)');
  if (javaMangel) return void console.log(`veraPDF: nicht geprüft (${javaMangel})`);
  const pdf = join(ziel, 'zugferd.pdf');
  // Batch-Dateien laufen über cmd; die Befehlszeile wird wörtlich übergeben, damit Leerzeichen in Pfaden nicht stören.
  const r = programm.endsWith('.bat')
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', `""${programm}" --flavour 3b "${pdf}""`], { encoding: 'utf8', windowsVerbatimArguments: true })
    : spawnSync(programm, ['--flavour', '3b', pdf], { encoding: 'utf8' });
  if (r.error || r.status === null) return void console.log(`veraPDF: nicht geprüft (Start fehlgeschlagen: ${r.error?.message ?? 'abgebrochen'})`);
  geprueft++;
  const ok = r.status === 0 && /isCompliant="true"/.test(r.stdout);
  console.log(ok ? 'veraPDF: PDF/A-3b konform' : `veraPDF: NICHT konform\n${r.stdout}`);
  if (!ok) process.exitCode = 1;
}

kosit();
veraPdf();
if (geprueft === 0) console.log('Nicht geprüft: Java mit KoSIT-Validator und/oder veraPDF unter tools/ fehlen (siehe Kopf dieser Datei).');
