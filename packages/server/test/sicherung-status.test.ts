import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leererStatus, leseStatusDatei, schreibeStatusDatei, STATUS_DATEI } from '../src/sicherung/status';

const JETZT = Date.UTC(2026, 9, 28, 17, 3, 11);
let ordner: string;
beforeEach(() => { ordner = mkdtempSync(join(tmpdir(), 'status-')); });
afterEach(() => rmSync(ordner, { recursive: true, force: true }));

describe('sicherung.json', () => {
  it('liefert ohne Datei den leeren Stand', () => {
    expect(leseStatusDatei(ordner, JETZT)).toEqual(leererStatus());
  });

  it('schreibt und liest denselben Stand', () => {
    const s = { ...leererStatus(), zielordner: 'E:\\Sicherung', letzteAenderung: '2026-10-28T17:00:00.000Z', letzteSicherung: { zeitpunkt: '2026-10-28T16:00:00.000Z', datei: 'buchhaltung-2026-10-28T170000.zip', anlass: 'manuell' as const, befunde: [] } };
    schreibeStatusDatei(ordner, s);
    expect(leseStatusDatei(ordner, JETZT)).toEqual(s);
    expect(readdirSync(ordner)).toEqual([STATUS_DATEI]);
  });

  it('legt eine ungültige Datei beiseite', () => {
    writeFileSync(join(ordner, STATUS_DATEI), '{kaputt');
    expect(leseStatusDatei(ordner, JETZT)).toEqual(leererStatus());
    expect(existsSync(join(ordner, STATUS_DATEI))).toBe(false);
    expect(existsSync(join(ordner, `${STATUS_DATEI}.defekt-2026-10-28T180311`))).toBe(true);
  });

  it('legt gültiges JSON mit falscher Struktur beiseite', () => {
    writeFileSync(join(ordner, STATUS_DATEI), JSON.stringify({ version: 1, zielordner: 42 }));
    expect(leseStatusDatei(ordner, JETZT)).toEqual(leererStatus());
    expect(existsSync(join(ordner, STATUS_DATEI))).toBe(false);
    expect(readFileSync(join(ordner, `${STATUS_DATEI}.defekt-2026-10-28T180311`), 'utf8')).toBe('{"version":1,"zielordner":42}');
  });

  it('lässt die Datei bei einem Lesefehler unverändert und meldet ihn', () => {
    // Ein Ordner an der Stelle der Datei: Lesen scheitert mit EISDIR, der Inhalt ist nicht ungültig.
    mkdirSync(join(ordner, STATUS_DATEI));
    expect(() => leseStatusDatei(ordner, JETZT)).toThrow(/sicherung\.json kann nicht gelesen werden/);
    expect(readdirSync(ordner)).toEqual([STATUS_DATEI]);
  });

  it('wiederholt das Lesen bei einer Sperre und gibt danach mit Fehler auf, ohne die Datei anzufassen', () => {
    const gueltig = { ...leererStatus(), zielordner: 'E:\Sicherung' };
    writeFileSync(join(ordner, STATUS_DATEI), JSON.stringify(gueltig));
    const gesperrt = Object.assign(new Error('gesperrt'), { code: 'EBUSY' });
    let n = 0;
    const kurzGesperrt = vi.fn((pfad: string) => {
      if (++n < 3) throw gesperrt;
      return readFileSync(pfad, 'utf8');
    });
    expect(leseStatusDatei(ordner, JETZT, kurzGesperrt)).toEqual(gueltig);
    expect(kurzGesperrt).toHaveBeenCalledTimes(3);
    const immer = vi.fn(() => { throw gesperrt; });
    expect(() => leseStatusDatei(ordner, JETZT, immer)).toThrow(/sicherung\.json kann nicht gelesen werden \(EBUSY/);
    expect(readdirSync(ordner)).toEqual([STATUS_DATEI]);
    expect(JSON.parse(readFileSync(join(ordner, STATUS_DATEI), 'utf8'))).toEqual(gueltig);
  });

  it('startet leer, wenn sich eine ungültige Datei nicht beiseitelegen lässt; das nächste Schreiben ersetzt sie', () => {
    writeFileSync(join(ordner, STATUS_DATEI), '{kaputt');
    // Ein vorhandener Ordner unter dem Zielnamen lässt das Umbenennen scheitern.
    mkdirSync(join(ordner, `${STATUS_DATEI}.defekt-2026-10-28T180311`));
    writeFileSync(join(ordner, `${STATUS_DATEI}.defekt-2026-10-28T180311`, 'x'), 'x');
    expect(leseStatusDatei(ordner, JETZT)).toEqual(leererStatus());
    schreibeStatusDatei(ordner, leererStatus());
    expect(leseStatusDatei(ordner, JETZT)).toEqual(leererStatus());
  });
});
