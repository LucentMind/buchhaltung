import { ManifestSchema, type Manifest, type StandKennzahlen } from '@buchhaltung/shared';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PassThrough, Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import yazl from 'yazl';
import type { Db } from '../db/connect';
import { AppFehler } from '../fehler';

/** Ordner des Datenordners, die ins Archiv gehören (Pfade mit /). */
export const BESTANDTEILE = ['belege', 'exports', 'agent/arbeitsordner'] as const;
export const MANIFEST = 'manifest.json';
const MANIFEST_MAX_BYTES = 10 * 1024 * 1024;

export class ArchivFehler extends AppFehler {
  constructor(nachricht: string) {
    super('ARCHIV_UNGUELTIG', nachricht, 400);
    this.name = 'ArchivFehler';
  }
}

export interface Kennzahlen extends StandKennzahlen {
  schemaVersion: number;
  seitengroesse: number;
}

export function leseKennzahlen(db: Db): Kennzahlen {
  const firma = (db.prepare('SELECT firma FROM stammdaten LIMIT 1').get() as { firma: string } | undefined)?.firma ?? '';
  const jahre = db.prepare('SELECT g.jahr, g.status, COUNT(b.id) AS buchungen FROM geschaeftsjahr g LEFT JOIN buchung b ON b.geschaeftsjahr_id = g.id GROUP BY g.id ORDER BY g.jahr').all() as Kennzahlen['jahre'];
  const belege = (db.prepare('SELECT COUNT(DISTINCT sha256) AS n FROM beleg').get() as { n: number }).n;
  const letzteAenderung = (db.prepare(
    'SELECT MAX(z) AS z FROM (SELECT MAX(geaendert_am) AS z FROM buchung UNION ALL SELECT MAX(zeitpunkt) FROM aenderungsprotokoll UNION ALL SELECT MAX(erstellt_am) FROM beleg)',
  ).get() as { z: string | null }).z;
  const schemaVersion = (db.prepare('SELECT MAX(version) AS v FROM schema_version').get() as { v: number | null }).v ?? 0;
  const seitengroesse = db.pragma('page_size', { simple: true }) as number;
  return { firma, jahre, belege, letzteAenderung, schemaVersion, seitengroesse };
}

/** Erlaubter Archivpfad: die DB-Datei oder eine Datei unterhalb eines Bestandteils; kein .., kein absoluter Pfad, kein Laufwerk, kein Backslash. */
export function istErlaubterPfad(pfad: string, dbDatei: string): boolean {
  if (pfad === dbDatei) return true;
  if (pfad.includes('\\') || pfad.includes(':') || pfad.startsWith('/')) return false;
  if (pfad.split('/').some((t) => t === '' || t === '.' || t === '..')) return false;
  return BESTANDTEILE.some((b) => pfad.startsWith(`${b}/`));
}

export interface ArchivDatei {
  /** Pfad im Archiv, mit /. */
  pfad: string;
  /** Absoluter Pfad auf der Platte. */
  quelle: string;
}

/** Alle Dateien der Bestandteile, sortiert; halbe Schreibvorgänge (`*.tmp-*`) bleiben draußen. */
export function sammleDateien(datenOrdner: string): ArchivDatei[] {
  const dateien: ArchivDatei[] = [];
  const laufe = (relativ: string) => {
    const abs = join(datenOrdner, ...relativ.split('/'));
    if (!existsSync(abs)) return;
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const rel = `${relativ}/${e.name}`;
      if (e.isDirectory()) laufe(rel);
      else if (e.isFile() && !e.name.includes('.tmp-')) dateien.push({ pfad: rel, quelle: join(abs, e.name) });
    }
  };
  for (const b of BESTANDTEILE) laufe(b);
  return dateien.sort((a, b) => a.pfad.localeCompare(b.pfad));
}

/**
 * Hängt eine Datei als Lesestrom an und hasht dabei genau die Bytes, die ins ZIP gehen. Das Versprechen erfüllt sich,
 * wenn yazl den Strom vollständig gelesen hat.
 */
function haengeAn(zip: yazl.ZipFile, quelle: string, pfad: string, compress: boolean): Promise<{ bytes: number; sha256: string }> {
  const h = createHash('sha256');
  let bytes = 0;
  const lesen = createReadStream(quelle);
  const durch = new Transform({
    transform(stueck: Buffer, _kodierung, weiter) {
      h.update(stueck);
      bytes += stueck.length;
      weiter(null, stueck);
    },
  });
  return new Promise((resolve, reject) => {
    lesen.on('error', (fehler) => durch.destroy(fehler));
    durch.on('error', reject);
    durch.on('end', () => resolve({ bytes, sha256: h.digest('hex') }));
    lesen.pipe(durch);
    zip.addReadStream(durch, pfad, { compress });
  });
}

/**
 * Schreibt das ZIP: DB komprimiert, übrige Dateien ungepackt (PDF/JPEG sind schon komprimiert), Manifest zuletzt.
 * Jede Datei wird beim Schreiben gehasht; ändert sie sich währenddessen, passt das Manifest trotzdem zum Archiv.
 * Die Dateien werden nacheinander angehängt, damit nicht für jede gleichzeitig ein Handle offen ist.
 */
export async function schreibeArchiv(ziel: string, db: { datei: string; quelle: string }, dateien: ArchivDatei[], kopf: Omit<Manifest, 'dateien' | 'datenbankDatei'>): Promise<Manifest> {
  const zip = new yazl.ZipFile();
  const schreiben = pipeline(zip.outputStream, createWriteStream(ziel));
  // Scheitert das Schreiben oder meldet yazl einen Fehler, liest yazl nicht weiter: dann nicht auf die Ströme warten.
  const abbruch = new Promise<never>((_, reject) => {
    zip.on('error', reject);
    schreiben.catch(reject);
  });
  abbruch.catch(() => undefined);
  try {
    const liste: Manifest['dateien'] = [];
    for (const e of [{ pfad: db.datei, quelle: db.quelle, compress: true }, ...dateien.map((d) => ({ ...d, compress: false }))]) {
      liste.push({ pfad: e.pfad, ...(await Promise.race([haengeAn(zip, e.quelle, e.pfad, e.compress), abbruch])) });
    }
    const manifest: Manifest = { ...kopf, datenbankDatei: db.datei, dateien: liste };
    zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), MANIFEST, { compress: true });
    zip.end();
    await Promise.race([schreiben, abbruch]);
    return manifest;
  } catch (e) {
    // Zieldatei schließen, damit der Aufrufer die Temp-Datei entfernen kann.
    (zip.outputStream as Readable).destroy();
    await schreiben.catch(() => undefined);
    throw e;
  }
}

function oeffne(pfad: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(pfad, { lazyEntries: true, autoClose: false }, (err, zip) => {
      if (err || !zip) reject(new ArchivFehler(`Archiv nicht lesbar: ${err?.message ?? 'unbekannt'}`));
      else resolve(zip);
    });
  });
}

function leseStrom(zip: yauzl.ZipFile, e: yauzl.Entry): Promise<Readable> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(e, (err, strom) => {
      if (err || !strom) reject(new ArchivFehler(`Eintrag ${e.fileName} nicht lesbar: ${err?.message ?? 'unbekannt'}`));
      else {
        // Der Strom von yauzl für ungepackte Einträge liefert über `for await` nichts (der Iterator hängt); über einen PassThrough funktioniert es.
        // Fehler der Quelle (zlib, Byte-Zählung) sind Archivfehler; Fehler auf der Zielseite bleiben unberührt.
        const durch = new PassThrough();
        strom.on('error', (fehler: Error) => durch.destroy(fehler instanceof AppFehler ? fehler : new ArchivFehler(`Archiv beschädigt: ${fehler.message}`)));
        // Bricht der Verbraucher früh ab, muss die Quelle zerstört werden, sonst bleibt der Dateihandle des Archivs offen (pipe() erledigt das nicht).
        durch.once('close', () => strom.destroy());
        strom.pipe(durch);
        resolve(durch);
      }
    });
  });
}

/** Ruft `je` für jeden Eintrag nacheinander auf; liefert `je` true, endet der Durchlauf. Schließt das Archiv immer. */
async function durchlaufe(zip: yauzl.ZipFile, je: (e: yauzl.Entry) => Promise<boolean>): Promise<void> {
  try {
    await new Promise<void>((resolve, reject) => {
      zip.on('error', (err: Error) => reject(err instanceof ArchivFehler ? err : new ArchivFehler(`Archiv beschädigt: ${err.message}`)));
      zip.on('end', () => resolve());
      zip.on('entry', (e: yauzl.Entry) => {
        je(e).then((fertig) => (fertig ? resolve() : zip.readEntry()), reject);
      });
      zip.readEntry();
    });
  } finally {
    zip.close();
  }
}

async function puffer(strom: Readable, max: number): Promise<Buffer> {
  const teile: Buffer[] = [];
  let n = 0;
  for await (const t of strom) {
    n += (t as Buffer).length;
    if (n > max) throw new ArchivFehler('manifest.json ist zu groß');
    teile.push(t as Buffer);
  }
  return Buffer.concat(teile);
}

function pruefeManifest(roh: Buffer): Manifest {
  let json: unknown;
  try {
    json = JSON.parse(roh.toString('utf8'));
  } catch {
    throw new ArchivFehler('manifest.json ist kein gültiges JSON');
  }
  const format = (json as { format?: unknown } | null)?.format;
  if (format !== 1) throw new ArchivFehler(`Unbekanntes Archivformat ${String(format)}`);
  const r = ManifestSchema.safeParse(json);
  if (!r.success) throw new ArchivFehler('manifest.json ist unvollständig');
  for (const d of r.data.dateien) if (!istErlaubterPfad(d.pfad, r.data.datenbankDatei)) throw new ArchivFehler(`Unzulässiger Pfad im Manifest: ${d.pfad}`);
  if (!r.data.dateien.some((d) => d.pfad === r.data.datenbankDatei)) throw new ArchivFehler('Datenbank fehlt im Manifest');
  return r.data;
}

/** Liest nur das Manifest (über das Zentralverzeichnis, ohne die übrigen Einträge zu entpacken). */
export async function leseManifest(archiv: string): Promise<Manifest> {
  const zip = await oeffne(archiv);
  const fund: { roh?: Buffer } = {};
  await durchlaufe(zip, async (e) => {
    if (e.fileName !== MANIFEST) return false;
    fund.roh = await puffer(await leseStrom(zip, e), MANIFEST_MAX_BYTES);
    return true;
  });
  if (!fund.roh) throw new ArchivFehler('Archiv enthält kein manifest.json');
  return pruefeManifest(fund.roh);
}

/** Entpackt nach `ziel` und prüft jeden Eintrag gegen das Manifest: erlaubter Pfad, Größe, SHA-256, Vollständigkeit. */
export async function entpacke(archiv: string, ziel: string): Promise<Manifest> {
  const manifest = await leseManifest(archiv);
  const erwartet = new Map(manifest.dateien.map((d) => [d.pfad, d]));
  const gesehen = new Set<string>();
  const zip = await oeffne(archiv);
  await durchlaufe(zip, async (e) => {
    if (e.fileName === MANIFEST || e.fileName.endsWith('/')) return false;
    const soll = erwartet.get(e.fileName);
    if (!soll || gesehen.has(e.fileName)) throw new ArchivFehler(`Unzulässiger Eintrag ${e.fileName}`);
    if (e.uncompressedSize !== soll.bytes) throw new ArchivFehler(`Größe von ${e.fileName} weicht vom Manifest ab`);
    gesehen.add(e.fileName);
    const pfad = join(ziel, ...e.fileName.split('/'));
    mkdirSync(dirname(pfad), { recursive: true });
    const h = createHash('sha256');
    await pipeline(
      await leseStrom(zip, e),
      async function* (quelle: AsyncIterable<Buffer>) {
        for await (const t of quelle) {
          h.update(t);
          yield t;
        }
      },
      createWriteStream(pfad),
    );
    if (h.digest('hex') !== soll.sha256) throw new ArchivFehler(`Prüfsumme von ${e.fileName} stimmt nicht`);
    return false;
  });
  for (const d of manifest.dateien) if (!gesehen.has(d.pfad)) throw new ArchivFehler(`Eintrag ${d.pfad} fehlt im Archiv`);
  return manifest;
}
