/**
 * Manueller Probelauf: startet eine echte SDK-Sitzung mit einem kleinen Fake-Port und stellt eine Frage.
 * Prüft Anmeldung, Tool-Aufruf und Ergebnis und gibt die Rohwerte aus, auf denen Annahmen der Anwendung beruhen
 * (apiKeySource, Werkzeugliste im init, queued_turn_count, total_cost_usd, subtype, is_error).
 * Aufruf: pnpm agent:probe (nicht Teil von pnpm test; nutzt die echte Anmeldung und verursacht Kosten).
 */
import { query, type Query, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Ereignis } from '@buchhaltung/shared';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { liesBeleg } from '../src/belegLesen';
import type { BuchhaltungsPort } from '../src/port';
import { AgentSitzung } from '../src/sitzung';

const konten = [
  { id: 1, nummer: '1200', name: 'Bank', typ: 'aktiv' as const, taxonomiePosition: null, aktiv: true },
  { id: 2, nummer: '4964', name: 'Software-Abos', typ: 'aufwand' as const, taxonomiePosition: null, aktiv: true },
];
const nichtImplementiert = (): never => { throw new Error('im Probelauf nicht verfügbar'); };

/** Lokaler Kalendertag (JJJJ-MM-TT), nicht der UTC-Tag von toISOString(). */
function heute(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Gültige einseitige PDF mit einer Textzeile (Helvetica), von Hand gebaut: die xref-Tabelle nennt die
 * Byte-Offsets der Objekte, jeder Eintrag genau 20 Byte. Nur ASCII-Text ohne Klammern und Backslash; 11 pt, damit
 * die Zeile auf die Seite passt (Claude sieht die Seite auch als Bild, abgeschnittener Text fehlt dort).
 */
function probePdf(zeile: string): Buffer {
  const inhalt = `BT /F1 11 Tf 50 720 Td (${zeile}) Tj ET`;
  const objekte = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(inhalt, 'latin1')} >>\nstream\n${inhalt}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objekte.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objekte.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objekte.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

const arbeitsordner = mkdtempSync(join(tmpdir(), 'agent-probe-'));
const pdfPfad = join(arbeitsordner, 'probe.pdf');
const pdf = probePdf('Probebeleg Muster GmbH: Rechnung 2026-10-001 vom 28.10.2026 ueber 59,99 EUR');
writeFileSync(pdfPfad, pdf);

const port: BuchhaltungsPort = {
  geschaeftsjahre: () => [{ id: 1, jahr: 2026, status: 'offen', abgeschlossenAm: null, ebilanzExportiertAm: null, taxonomieVersion: '6.8' }],
  konten: (nurAktive) => (nurAktive ? konten.filter((k) => k.aktiv) : konten),
  saldenliste: () => [{ konto: '1200', name: 'Bank', ebCent: 0, sollCent: 500000, habenCent: -123456, saldoCent: 376544 }],
  kontenblatt: () => ({ zeilen: [] }), buchungenSuchen: () => [], buchung: nichtImplementiert, belegnummerVorschlag: () => '2026-10-001',
  dashboard: () => ({ jahr: 2026 }), pruefungen: () => [], abschlussStatus: () => ({ jahr: 2026 }), auswertung: () => ({}), vorlagen: () => [], anlagen: () => [], afaPlan: () => [],
  klaerungen: () => [], fristen: () => [], ustva: () => ({}), protokoll: () => [],
  einstellungen: () => ({ hebesatzProzent: 490, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: null }),
  stammdaten: nichtImplementiert,
  anhaenge: () => [{ id: 1, dateiname: 'probe.pdf', mime: 'application/pdf', groesseBytes: pdf.length, pfad: pdfPfad, belegSha256: null }],
  heute,
  buchungErstellen: nichtImplementiert, buchungAendern: nichtImplementiert, buchungStornieren: nichtImplementiert, buchungLoeschen: nichtImplementiert, belegAnhaengen: nichtImplementiert,
  belegEntfernen: nichtImplementiert, kontoAnlegen: nichtImplementiert, kontoAendern: nichtImplementiert, vorlageAnlegen: nichtImplementiert, vorlageAendern: nichtImplementiert,
  vorlageLoeschen: nichtImplementiert, anlageAnlegen: nichtImplementiert, anlageAendern: nichtImplementiert, anlageLoeschen: nichtImplementiert, klaerungErledigen: nichtImplementiert,
  abschlussSchrittErzeugen: nichtImplementiert, rueckstellungSetzen: nichtImplementiert, jahrAbschliessen: nichtImplementiert, fristErledigt: nichtImplementiert,
  einstellungenSchreiben: nichtImplementiert, stammdatenSchreiben: nichtImplementiert,
  rechnungen: () => [], rechnung: nichtImplementiert, offenePosten: () => [], kunden: () => [], artikel: () => [],
  rechnungEntwurfAnlegen: nichtImplementiert, rechnungEntwurfAendern: nichtImplementiert, kundeAnlegen: nichtImplementiert,
  projekte: () => [], projektauswertung: () => ({}), projektZuordnen: nichtImplementiert,
};

/** Rohbeobachtungen aus den SDK-Nachrichten, die die Ereignisse der Sitzung nicht tragen. */
let rohInit = false;
/** subtype und is_error des ersten result; erfolgreich nur mit subtype 'success' und ohne is_error. */
let rohErgebnis: { subtype: unknown; isError: unknown } | null = null;
function beobachte(m: SDKMessage): void {
  const roh = m as unknown as Record<string, unknown>;
  if (m.type === 'system' && roh['subtype'] === 'init') {
    rohInit = true;
    console.log(`[roh] init.apiKeySource = ${JSON.stringify(roh['apiKeySource'])}`);
    console.log(`[roh] init.tools = ${JSON.stringify(roh['tools'])}`);
  }
  if (m.type === 'result') {
    rohErgebnis ??= { subtype: roh['subtype'], isError: roh['is_error'] };
    console.log(`[roh] result.subtype = ${JSON.stringify(roh['subtype'])}, is_error = ${JSON.stringify(roh['is_error'])}`);
    console.log(`[roh] result.total_cost_usd = ${JSON.stringify(roh['total_cost_usd'])}`);
    console.log(`[roh] result.queued_turn_count = ${'queued_turn_count' in roh ? JSON.stringify(roh['queued_turn_count']) : 'nicht vorhanden'}`);
  }
}

/** Echte query(), deren Nachrichtenstrom mitgelesen wird; alle übrigen Methoden gehen unverändert an das Original. */
function beobachteteQuery(...args: Parameters<typeof query>): Query {
  const q = query(...args);
  async function* strom(): AsyncGenerator<SDKMessage, void> {
    for await (const m of q) {
      beobachte(m);
      yield m;
    }
  }
  return new Proxy(q, {
    get(ziel, name) {
      if (name === Symbol.asyncIterator) return () => strom();
      const wert = Reflect.get(ziel, name, ziel) as unknown;
      return typeof wert === 'function' ? (wert as (...a: unknown[]) => unknown).bind(ziel) : wert;
    },
  });
}

const gesehen = new Set<Ereignis['art']>();
let fertig = false;

/**
 * Setzt process.exitCode statt process.exit(), damit die Ausgabe vollständig geschrieben wird; der Prozess endet,
 * sobald die Sitzung beendet ist. Ein nicht haltender Timer beendet ihn trotzdem, falls etwas hängen bleibt.
 */
function beendeProzess(code: number): void {
  clearTimeout(zeitlimit);
  process.exitCode = code;
  setTimeout(() => process.exit(), 5_000).unref();
}

function abschluss(): void {
  if (fertig) return;
  fertig = true;
  s.beenden();
  const fehlend = (['init', 'werkzeug_start', 'runde_ende'] as const).filter((a) => !gesehen.has(a));
  const gruende = [
    ...(fehlend.length > 0 ? [`fehlt: ${fehlend.join(', ')}`] : []),
    ...(gesehen.has('fehler') ? ['fehler-Ereignis'] : []),
    ...(!rohInit ? ['kein init im Rohstrom'] : []),
    ...(!rohErgebnis ? ['kein result im Rohstrom'] : []),
    ...(rohErgebnis && rohErgebnis.subtype !== 'success' ? [`result.subtype ${JSON.stringify(rohErgebnis.subtype)}`] : []),
    ...(rohErgebnis && rohErgebnis.isError === true ? ['result.is_error'] : []),
  ];
  console.log(gruende.length === 0 ? 'PROBE OK' : `PROBE FEHLGESCHLAGEN (${gruende.join('; ')}; gesehen: ${[...gesehen].join(', ')})`);
  beendeProzess(gruende.length === 0 ? 0 : 1);
}

const s = new AgentSitzung(
  { unterhaltungId: 0, modell: 'claude-sonnet-5-5', budgetUsd: 0.5, arbeitsordner, sdkSessionId: null, port, queryFn: beobachteteQuery as unknown as typeof query },
  (e) => {
    gesehen.add(e.art);
    if (e.art === 'init') console.log(`init: Anmeldequelle ${e.anmeldequelle}, Modell ${e.modell}, Session ${e.sdkSessionId}`);
    if (e.art === 'werkzeug_start') console.log(`Tool: ${e.tool}`, JSON.stringify(e.eingabe));
    if (e.art === 'freigabe_anfrage') console.log(`ACHTUNG unerwartete Freigabe-Anfrage für ${e.tool} (die Probe fragt nur lesend; Read läuft ohne Karte)`);
    if (e.art === 'nachricht') console.log(`Antwort: ${e.text}`);
    if (e.art === 'runde_ende') console.log(`Runde: ${e.kostenGesamtUsd.toFixed(4)} USD (total_cost_usd), ${e.dauerMs} ms, ${e.subtype}`);
    if (e.art === 'fehler') console.error(`Fehler ${e.code}: ${e.text}`);
    if (e.art === 'runde_ende' || e.art === 'fehler') abschluss();
  },
);

const zeitlimit = setTimeout(() => {
  if (fertig) return;
  fertig = true;
  console.error('PROBE FEHLGESCHLAGEN (Zeitüberschreitung)');
  s.beenden();
  beendeProzess(1);
}, 180_000);

// Belegeingang: ein einzelner Lauf mit Sonnet, nur Read auf probe.pdf.
const beleg = await liesBeleg({ pfad: pdfPfad, modell: 'claude-sonnet-5-5', maxBudgetUsd: 0.25 });
console.log('liesBeleg:', JSON.stringify(beleg));
if (!beleg.ok || beleg.werte.bruttoCent !== 5_999 || beleg.werte.datum !== '2026-10-28') {
  console.error('PROBE FEHLGESCHLAGEN (liesBeleg)');
  beendeProzess(1);
}

s.start();
s.sende({
  text: 'Welche Konten sind aktiv? Nenne sie als Liste. Lies außerdem den Anhang probe.pdf und sage, ob er Text enthält.',
  kontext: { heute: heute(), kontext: { jahr: 2026, seite: '/' }, jahrStatus: 'offen', anhaenge: port.anhaenge() },
});
