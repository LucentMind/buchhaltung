import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { closeSync, openSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pruefeBelegdateien, pruefeDaten, pruefeDatenbank } from '../src/sicherung/pruefung';
import { buche, haengeAn, PDF, umgebung, type Umgebung } from './sicherungHelfer';

const sha = createHash('sha256').update(PDF).digest('hex');
let u: Umgebung;
let belege: string;
beforeEach(async () => {
  u = await umgebung();
  belege = join(u.datenOrdner, 'belege');
});
afterEach(async () => u.aufraeumen());

describe('Integritätsprüfung', () => {
  it('meldet bei sauberen Daten nichts', async () => {
    await haengeAn(u.app, await buche(u.app));
    expect(pruefeDaten(u.db, belege, 'voll')).toEqual([]);
    expect(pruefeDaten(u.db, belege, 'schnell')).toEqual([]);
  });

  it('erkennt fehlende und veränderte Belegdateien', async () => {
    const id = await buche(u.app);
    await haengeAn(u.app, id);
    writeFileSync(join(belege, `${sha}.pdf`), '%PDF-verändert');
    expect(pruefeBelegdateien(u.db, belege, 'voll')).toEqual([expect.objectContaining({ code: 'BELEGDATEI_HASH', schwere: 'fehler', sha256: sha, buchungIds: [id] })]);
    expect(pruefeBelegdateien(u.db, belege, 'schnell')).toEqual([]);
    rmSync(join(belege, `${sha}.pdf`));
    expect(pruefeBelegdateien(u.db, belege, 'schnell')).toEqual([expect.objectContaining({ code: 'BELEGDATEI_FEHLT', schwere: 'fehler', buchungIds: [id] })]);
  });

  it('meldet verwaiste Dateien und Temp-Reste als Hinweis', () => {
    writeFileSync(join(belege, `${'a'.repeat(64)}.pdf`), PDF);
    writeFileSync(join(belege, `${'b'.repeat(64)}.pdf.tmp-abc123`), PDF);
    const befunde = pruefeBelegdateien(u.db, belege, 'voll');
    expect(befunde.map((b) => [b.code, b.schwere])).toEqual([['BELEGDATEI_VERWAIST', 'hinweis'], ['TEMP_RESTE', 'hinweis']]);
  });

  it('erkennt verwaiste Fremdschlüssel', () => {
    u.db.pragma('foreign_keys = OFF');
    u.db.prepare('INSERT INTO beleg (buchung_id, sha256, dateiname_original, mime, groesse_bytes) VALUES (999, ?, ?, ?, ?)').run('c'.repeat(64), 'x.pdf', 'application/pdf', 1);
    u.db.pragma('foreign_keys = ON');
    expect(pruefeDatenbank(u.db, 'voll').map((b) => b.code)).toEqual(['FREMDSCHLUESSEL']);
    expect(pruefeDatenbank(u.db, 'schnell')).toEqual([]);
  });

  it('erkennt eine beschädigte Datenbankdatei', () => {
    const pfad = join(u.wurzel, 'kaputt.sqlite');
    const d = new Database(pfad);
    d.exec('CREATE TABLE t (x BLOB); WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000) INSERT INTO t SELECT randomblob(100) FROM n;');
    d.close();
    const fd = openSync(pfad, 'r+');
    writeSync(fd, Buffer.alloc(4096, 0xff), 0, 4096, 3 * 4096);
    closeSync(fd);
    const k = new Database(pfad, { readonly: true });
    try {
      expect(pruefeDatenbank(k, 'voll').map((b) => b.code)).toContain('DB_INTEGRITAET');
    } finally {
      k.close();
    }
  });
});
