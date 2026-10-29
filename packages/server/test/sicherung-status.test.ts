import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
});
