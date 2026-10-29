import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pruefeBelegdateien } from '../src/sicherung/pruefung';
import { testDb } from './helfer';

describe('Datenprüfung und Belegeingang', () => {
  it('meldet Dateien wartender Belege nicht als verwaist, echte Waisen weiterhin', () => {
    const db = testDb();
    const ordner = mkdtempSync(join(tmpdir(), 'pruef-eingang-'));
    const belege = join(ordner, 'belege');
    mkdirSync(belege);
    const wartend = 'c'.repeat(64);
    const waise = 'd'.repeat(64);
    writeFileSync(join(belege, `${wartend}.pdf`), 'x');
    writeFileSync(join(belege, `${waise}.png`), 'y');
    db.prepare(`INSERT INTO beleg_eingang (sha256, dateiname, mime, groesse_bytes, quelle, status) VALUES (?, 'e.pdf', 'application/pdf', 1, 'ablage', 'nicht_erkannt')`).run(wartend);
    const verwaist = pruefeBelegdateien(db, belege, 'voll').filter((b) => b.code === 'BELEGDATEI_VERWAIST').map((b) => b.sha256);
    expect(verwaist).toEqual([waise]);
    rmSync(ordner, { recursive: true, force: true });
  });
});
