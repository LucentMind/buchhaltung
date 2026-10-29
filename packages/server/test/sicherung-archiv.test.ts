import type { Manifest } from '@buchhaltung/shared';
import { createHash } from 'node:crypto';
import fs, { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import yazl from 'yazl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArchivFehler, entpacke, istErlaubterPfad, leseManifest, sammleDateien, schreibeArchiv } from '../src/sicherung/archiv';

/** Lesestrom-Haken für Dateien, die der Produktivcode über den ESM-Import von node:fs öffnet (yazl/yauzl nutzen das echte fs). */
const lesen = vi.hoisted(() => ({ beiEnde: null as ((pfad: string) => void) | null }));
vi.mock('node:fs', async (importOriginal) => {
  const echt = await importOriginal<typeof import('node:fs')>();
  const createReadStream = ((...args: Parameters<typeof echt.createReadStream>) => {
    const strom = echt.createReadStream(...args);
    const haken = lesen.beiEnde;
    if (haken) strom.once('end', () => haken(String(args[0])));
    return strom;
  }) as typeof echt.createReadStream;
  return { ...echt, createReadStream };
});

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const KOPF: Omit<Manifest, 'dateien' | 'datenbankDatei'> = {
  format: 1, erstellt: '2026-10-28T17:03:11.000Z', anlass: 'manuell', appVersion: '0.1.0', schemaVersion: 7, seitengroesse: 4096,
  firma: 'Muster GmbH', jahre: [], belege: 1, letzteAenderung: null, pruefung: { ok: true, befunde: [] },
};

let w: string;
let daten: string;
beforeEach(() => {
  w = mkdtempSync(join(tmpdir(), 'archiv-'));
  daten = join(w, 'daten');
  mkdirSync(join(daten, 'belege'), { recursive: true });
  mkdirSync(join(daten, 'exports'), { recursive: true });
  mkdirSync(join(daten, 'agent', 'arbeitsordner', '3'), { recursive: true });
  writeFileSync(join(daten, 'buchhaltung.sqlite'), 'db-inhalt');
  writeFileSync(join(daten, 'belege', `${'a'.repeat(64)}.pdf`), '%PDF-beleg');
  writeFileSync(join(daten, 'belege', `${'b'.repeat(64)}.pdf.tmp-123`), 'halb');
  writeFileSync(join(daten, 'exports', 'ebilanz-2025.xbrl'), '<xbrl/>');
  writeFileSync(join(daten, 'agent', 'arbeitsordner', '3', 'x.png'), 'png');
  writeFileSync(join(daten, 'sicherung.json'), '{}');
  writeFileSync(join(daten, 'buchhaltung.sqlite.bak-2026'), 'alt');
  writeFileSync(join(daten, 'Buchungsarchiv.vor-x.xls'), 'fremd');
});
afterEach(() => rmSync(w, { recursive: true, force: true }));

/** Baut ein ZIP von Hand, um kaputte Archive zu erzeugen. */
async function bauZip(ziel: string, eintraege: { name: string; daten: Buffer | string }[], manifest: unknown): Promise<void> {
  const zip = new yazl.ZipFile();
  for (const e of eintraege) zip.addBuffer(Buffer.from(e.daten), e.name, { compress: false });
  zip.addBuffer(Buffer.from(JSON.stringify(manifest)), 'manifest.json');
  zip.end();
  await pipeline(zip.outputStream, createWriteStream(ziel));
}

describe('Archiv', () => {
  it('sammelt nur die Bestandteile und lässt Temp-Dateien weg', () => {
    expect(sammleDateien(daten).map((d) => d.pfad)).toEqual([
      'agent/arbeitsordner/3/x.png',
      `belege/${'a'.repeat(64)}.pdf`,
      'exports/ebilanz-2025.xbrl',
    ]);
  });

  it('prüft Pfade gegen die Bestandteile', () => {
    expect(istErlaubterPfad('buchhaltung.sqlite', 'buchhaltung.sqlite')).toBe(true);
    expect(istErlaubterPfad('belege/x.pdf', 'buchhaltung.sqlite')).toBe(true);
    expect(istErlaubterPfad('agent/arbeitsordner/1/a.pdf', 'buchhaltung.sqlite')).toBe(true);
    for (const p of ['../x', 'belege/../../x', '/etc/passwd', 'C:/x', 'belege\\x', 'fremd/x', 'belege/', 'agent/x', 'sicherung.json']) {
      expect(istErlaubterPfad(p, 'buchhaltung.sqlite'), p).toBe(false);
    }
  });

  it('schreibt ein Archiv und entpackt es mit identischem Inhalt', async () => {
    const zip = join(w, 'a.zip');
    const m = await schreibeArchiv(zip, { datei: 'buchhaltung.sqlite', quelle: join(daten, 'buchhaltung.sqlite') }, sammleDateien(daten), KOPF);
    expect(m.datenbankDatei).toBe('buchhaltung.sqlite');
    expect(m.dateien.map((d) => d.pfad)).toEqual(['buchhaltung.sqlite', 'agent/arbeitsordner/3/x.png', `belege/${'a'.repeat(64)}.pdf`, 'exports/ebilanz-2025.xbrl']);
    expect(m.dateien[0]).toEqual({ pfad: 'buchhaltung.sqlite', bytes: 9, sha256: sha('db-inhalt') });
    expect(await leseManifest(zip)).toEqual(m);
    const ziel = join(w, 'entpackt');
    expect(await entpacke(zip, ziel)).toEqual(m);
    expect(readFileSync(join(ziel, 'belege', `${'a'.repeat(64)}.pdf`), 'utf8')).toBe('%PDF-beleg');
    expect(readFileSync(join(ziel, 'agent', 'arbeitsordner', '3', 'x.png'), 'utf8')).toBe('png');
    expect(existsSync(join(ziel, 'manifest.json'))).toBe(false);
  });

  it('bildet Prüfsumme und Größe aus den Bytes im Archiv, auch wenn sich eine Datei beim Schreiben ändert', async () => {
    const zip = join(w, 'g.zip');
    const beleg = join(daten, 'belege', `${'a'.repeat(64)}.pdf`);
    const dateien = sammleDateien(daten);
    // Nach dem ersten vollständigen Lesen des Belegs wird er überschrieben: gleiche Größe, anderer Inhalt.
    let geaendert = false;
    lesen.beiEnde = (pfad) => {
      if (pfad !== beleg || geaendert) return;
      geaendert = true;
      writeFileSync(beleg, '%PDF-xxxxx');
    };
    let m: Manifest;
    try {
      m = await schreibeArchiv(zip, { datei: 'buchhaltung.sqlite', quelle: join(daten, 'buchhaltung.sqlite') }, dateien, KOPF);
    } finally {
      lesen.beiEnde = null;
    }
    expect(geaendert).toBe(true);
    const ziel = join(w, 'g-ziel');
    expect(await entpacke(zip, ziel)).toEqual(m);
    const inhalt = readFileSync(join(ziel, 'belege', `${'a'.repeat(64)}.pdf`));
    expect(m.dateien.find((d) => d.pfad === `belege/${'a'.repeat(64)}.pdf`)).toEqual({ pfad: `belege/${'a'.repeat(64)}.pdf`, bytes: 10, sha256: sha(inhalt) });
  });

  it('bricht ab, wenn eine Datei vor dem Lesen verschwindet, und gibt die Zieldatei frei', async () => {
    const zip = join(w, 'h.zip');
    const dateien = [...sammleDateien(daten), { pfad: 'exports/weg.txt', quelle: join(daten, 'exports', 'weg.txt') }];
    await expect(schreibeArchiv(zip, { datei: 'buchhaltung.sqlite', quelle: join(daten, 'buchhaltung.sqlite') }, dateien, KOPF)).rejects.toMatchObject({ code: 'ENOENT' });
    rmSync(zip);
    expect(existsSync(zip)).toBe(false);
  });

  it('lehnt unbekanntes Format, fehlendes Manifest und unzulässige Pfade ab', async () => {
    const zip = join(w, 'b.zip');
    await bauZip(zip, [], { ...KOPF, format: 2, datenbankDatei: 'buchhaltung.sqlite', dateien: [] });
    await expect(leseManifest(zip)).rejects.toThrow('Unbekanntes Archivformat 2');
    await bauZip(zip, [{ name: 'fremd/x.txt', daten: 'x' }], { ...KOPF, datenbankDatei: 'buchhaltung.sqlite', dateien: [{ pfad: 'buchhaltung.sqlite', bytes: 1, sha256: sha('d') }, { pfad: 'fremd/x.txt', bytes: 1, sha256: sha('x') }] });
    await expect(leseManifest(zip)).rejects.toThrow('Unzulässiger Pfad im Manifest: fremd/x.txt');
    await bauZip(zip, [], { ...KOPF, erstellt: 'kaputt', datenbankDatei: 'buchhaltung.sqlite', dateien: [{ pfad: 'buchhaltung.sqlite', bytes: 1, sha256: sha('d') }] });
    await expect(leseManifest(zip)).rejects.toMatchObject({ code: 'ARCHIV_UNGUELTIG', message: 'manifest.json ist unvollständig' });
    writeFileSync(zip, 'kein zip');
    await expect(leseManifest(zip)).rejects.toBeInstanceOf(ArchivFehler);
  });

  it('lehnt falsche Größe, falsche Prüfsumme, fehlende und fremde Einträge ab', async () => {
    const zip = join(w, 'c.zip');
    const db = { name: 'buchhaltung.sqlite', daten: 'd' };
    const basis = { ...KOPF, datenbankDatei: 'buchhaltung.sqlite' };
    await bauZip(zip, [db], { ...basis, dateien: [{ pfad: db.name, bytes: 99, sha256: sha('d') }] });
    await expect(entpacke(zip, join(w, 'z1'))).rejects.toThrow('Größe von buchhaltung.sqlite weicht vom Manifest ab');
    await bauZip(zip, [db], { ...basis, dateien: [{ pfad: db.name, bytes: 1, sha256: sha('x') }] });
    await expect(entpacke(zip, join(w, 'z2'))).rejects.toThrow('Prüfsumme von buchhaltung.sqlite stimmt nicht');
    await bauZip(zip, [db], { ...basis, dateien: [{ pfad: db.name, bytes: 1, sha256: sha('d') }, { pfad: 'belege/a.pdf', bytes: 1, sha256: sha('a') }] });
    await expect(entpacke(zip, join(w, 'z3'))).rejects.toThrow('Eintrag belege/a.pdf fehlt im Archiv');
    await bauZip(zip, [db, { name: 'belege/b.pdf', daten: 'b' }], { ...basis, dateien: [{ pfad: db.name, bytes: 1, sha256: sha('d') }] });
    await expect(entpacke(zip, join(w, 'z4'))).rejects.toThrow('Unzulässiger Eintrag belege/b.pdf');
  });

  it('meldet beschädigte Archivdaten als ArchivFehler statt als allgemeinen Fehler', async () => {
    const zip = join(w, 'k.zip');
    writeFileSync(join(daten, 'buchhaltung.sqlite'), 'db-inhalt '.repeat(500));
    await schreibeArchiv(zip, { datei: 'buchhaltung.sqlite', quelle: join(daten, 'buchhaltung.sqlite') }, sammleDateien(daten), KOPF);
    const roh = readFileSync(zip);
    // Der DB-Eintrag steht zuerst und ist deflate-komprimiert; sein Datenbereich beginnt hinter lokalem Header, Name und Extra-Feld.
    expect(roh.readUInt32LE(0)).toBe(0x04034b50);
    expect(roh.readUInt16LE(8)).toBe(8);
    const datenStart = 30 + roh.readUInt16LE(26) + roh.readUInt16LE(28);
    roh[datenStart] = 0xff; // BTYPE=11 ist im Deflate-Strom ungültig
    writeFileSync(zip, roh);
    const fehler = await entpacke(zip, join(w, 'k-ziel')).catch((e: unknown) => e);
    expect(fehler).toBeInstanceOf(ArchivFehler);
    expect((fehler as ArchivFehler).message).toContain('Archiv beschädigt');
  });

  it('gibt das Archiv frei, wenn das Schreiben der Zieldatei fehlschlägt', async () => {
    const zip = join(w, 'f.zip');
    writeFileSync(join(daten, 'belege', `${'c'.repeat(64)}.pdf`), Buffer.alloc(5 * 1024 * 1024, 'x'));
    await schreibeArchiv(zip, { datei: 'buchhaltung.sqlite', quelle: join(daten, 'buchhaltung.sqlite') }, sammleDateien(daten), KOPF);
    const ziel = join(w, 'f-ziel');
    // Ein Ordner an der Stelle der Zieldatei lässt das Öffnen des Schreibstroms fehlschlagen, während der ungepackte Eintrag gelesen wird.
    mkdirSync(join(ziel, 'belege', `${'c'.repeat(64)}.pdf`), { recursive: true });
    // yauzl öffnet und schließt das Archiv über das fs-Modul; so lässt sich prüfen, dass jeder Handle wieder frei wird
    // (ein Löschversuch genügt nicht, weil Node unter Windows mit FILE_SHARE_DELETE öffnet).
    const offen = new Set<number>();
    const originalOpen = fs.open;
    const originalClose = fs.close;
    vi.spyOn(fs, 'open').mockImplementation(((pfad: string, ...args: unknown[]) => {
      const cb = args.pop() as (err: Error | null, fd: number) => void;
      return (originalOpen as (...a: unknown[]) => void)(pfad, ...args, (err: Error | null, fd: number) => {
        if (!err && pfad === zip) offen.add(fd);
        cb(err, fd);
      });
    }) as never);
    vi.spyOn(fs, 'close').mockImplementation(((fd: number, cb: (err: Error | null) => void) => {
      offen.delete(fd);
      return originalClose(fd, cb);
    }) as never);
    try {
      const fehler = await entpacke(zip, ziel).catch((e: unknown) => e);
      expect(fehler).toBeInstanceOf(Error);
      expect(fehler).not.toBeInstanceOf(ArchivFehler);
      await vi.waitFor(() => expect([...offen]).toEqual([]), { timeout: 1000 });
    } finally {
      vi.restoreAllMocks();
    }
    rmSync(zip);
  });

  it('schreibt bei ../-Einträgen nichts außerhalb des Ziels (Zip-Slip)', async () => {
    const zip = join(w, 'd.zip');
    // Gleich lange Namen, damit sich die Rohbytes von Hand ersetzen lassen.
    await bauZip(zip, [{ name: 'buchhaltung.sqlite', daten: 'd' }, { name: 'belege/abc.pd', daten: 'x' }], { ...KOPF, datenbankDatei: 'buchhaltung.sqlite', dateien: [{ pfad: 'buchhaltung.sqlite', bytes: 1, sha256: sha('d') }, { pfad: 'belege/abc.pd', bytes: 1, sha256: sha('x') }] });
    const roh = readFileSync(zip);
    const alt = Buffer.from('belege/abc.pd');
    const neu = Buffer.from('../../abc.pdf');
    for (let i = roh.indexOf(alt); i !== -1; i = roh.indexOf(alt, i + 1)) neu.copy(roh, i);
    writeFileSync(zip, roh);
    await expect(entpacke(zip, join(w, 'e', 'f'))).rejects.toBeInstanceOf(ArchivFehler);
    expect(existsSync(join(w, 'abc.pdf'))).toBe(false);
  });
});
