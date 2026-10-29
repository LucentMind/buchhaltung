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

const java = spawnSync('java', ['-version'], { encoding: 'utf8' });
const jar = existsSync(join(tools, 'kosit')) ? readdirSync(join(tools, 'kosit')).find((f) => f.endsWith('-standalone.jar')) : undefined;
let geprueft = 0;
if (java.status === 0 && jar && existsSync(join(tools, 'kosit', 'xrechnung-config', 'scenarios.xml'))) {
  const r = spawnSync('java', ['-jar', join(tools, 'kosit', jar), '-s', join(tools, 'kosit', 'xrechnung-config', 'scenarios.xml'), '-r', join(tools, 'kosit', 'xrechnung-config'), '-o', ziel, join(ziel, 'xrechnung.xml')], { stdio: 'inherit' });
  console.log(r.status === 0 ? 'KoSIT: XRechnung gültig' : 'KoSIT: XRechnung UNGÜLTIG');
  geprueft++;
  if (r.status !== 0) process.exitCode = 1;
}
const verapdf = ['verapdf', 'verapdf.bat'].map((n) => join(tools, 'verapdf', n)).find(existsSync);
if (verapdf) {
  const r = spawnSync(verapdf, ['--flavour', '3b', join(ziel, 'zugferd.pdf')], { encoding: 'utf8', shell: verapdf.endsWith('.bat') });
  const ok = r.status === 0 && /isCompliant="true"/.test(r.stdout);
  console.log(ok ? 'veraPDF: PDF/A-3b konform' : `veraPDF: NICHT konform\n${r.stdout}`);
  geprueft++;
  if (!ok) process.exitCode = 1;
}
if (geprueft === 0) console.log('Nicht geprüft: Java mit KoSIT-Validator und/oder veraPDF unter tools/ fehlen (siehe Kopf dieser Datei).');
