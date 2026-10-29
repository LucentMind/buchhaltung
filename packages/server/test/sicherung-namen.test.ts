import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { zuLoeschen } from '../src/sicherung/aufbewahrung';
import { archivName, freierArchivName, leseArchivName, stempel } from '../src/sicherung/namen';

/** Archivname für einen Kalendertag, 10 Uhr UTC (in Berlin derselbe Tag). */
const tag = (j: number, m: number, t: number) => archivName(Date.UTC(j, m - 1, t, 10, 0, 0));

describe('Archivnamen', () => {
  it('stempelt in Europe/Berlin, Winter- und Sommerzeit', () => {
    expect(stempel(Date.UTC(2026, 9, 28, 17, 3, 11))).toBe('2026-10-28T180311');
    expect(stempel(Date.UTC(2026, 6, 1, 10, 0, 0))).toBe('2026-07-01T120000');
  });

  it('liest nur Namen nach dem Muster', () => {
    expect(leseArchivName('buchhaltung-2026-10-28T180311-2.zip')).toEqual({ name: 'buchhaltung-2026-10-28T180311-2.zip', jahr: 2026, monat: 10, schluessel: '20261028180311-0002' });
    expect(leseArchivName('buchhaltung-2026-10-28T180311.zip')?.schluessel).toBe('20261028180311-0001');
    expect(leseArchivName('buchhaltung-2026-10-28.zip')).toBeNull();
    expect(leseArchivName('.buchhaltung-2026-10-28T180311.zip.tmp')).toBeNull();
    expect(leseArchivName('notiz.txt')).toBeNull();
  });

  it('hängt -2, -3 an, wenn der Name schon belegt ist', () => {
    const ordner = mkdtempSync(join(tmpdir(), 'namen-'));
    try {
      const ms = Date.UTC(2026, 9, 28, 17, 3, 11);
      expect(freierArchivName(ordner, ms)).toBe('buchhaltung-2026-10-28T180311.zip');
      writeFileSync(join(ordner, 'buchhaltung-2026-10-28T180311.zip'), '');
      expect(freierArchivName(ordner, ms)).toBe('buchhaltung-2026-10-28T180311-2.zip');
      writeFileSync(join(ordner, '.buchhaltung-2026-10-28T180311-2.zip.tmp'), '');
      expect(freierArchivName(ordner, ms)).toBe('buchhaltung-2026-10-28T180311-3.zip');
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  });
});

describe('Aufbewahrung', () => {
  const jetzt = Date.UTC(2026, 9, 28, 12);

  it('behält die 10 neuesten', () => {
    const namen = Array.from({ length: 15 }, (_, i) => tag(2026, 10, i + 1));
    expect(zuLoeschen(namen, jetzt).sort()).toEqual([1, 2, 3, 4, 5].map((t) => tag(2026, 10, t)).sort());
  });

  it('behält je Monat der letzten 12 und je Jahr die letzte', () => {
    const oktober = Array.from({ length: 10 }, (_, i) => tag(2026, 10, i + 1));
    const alt = [tag(2024, 3, 10), tag(2024, 12, 1), tag(2025, 10, 5), tag(2025, 11, 2), tag(2025, 11, 20), tag(2026, 1, 15)];
    expect(zuLoeschen([...alt, ...oktober], jetzt).sort()).toEqual([tag(2024, 3, 10), tag(2025, 10, 5), tag(2025, 11, 2)].sort());
  });

  it('fasst fremde Dateien nie an', () => {
    expect(zuLoeschen(['foto.jpg', 'buchhaltung-kaputt.zip', '.buchhaltung-2026-10-01T100000.zip.tmp'], jetzt)).toEqual([]);
  });
});
