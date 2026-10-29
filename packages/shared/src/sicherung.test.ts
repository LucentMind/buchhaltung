import { describe, expect, it } from 'vitest';
import { bestaetigungFuer, ManifestSchema, type Manifest } from './sicherung';

const manifest: Manifest = {
  format: 1,
  erstellt: '2026-10-28T17:03:11.000Z',
  anlass: 'manuell',
  appVersion: '0.1.0',
  schemaVersion: 7,
  datenbankDatei: 'buchhaltung.sqlite',
  seitengroesse: 4096,
  firma: 'Muster GmbH',
  jahre: [{ jahr: 2026, status: 'offen', buchungen: 3 }],
  belege: 1,
  letzteAenderung: '2026-10-28T17:00:00.000Z',
  dateien: [{ pfad: 'buchhaltung.sqlite', bytes: 4096, sha256: 'a'.repeat(64) }],
  pruefung: { ok: true, befunde: [] },
};

describe('sicherung', () => {
  it('nimmt ein gültiges Manifest an', () => {
    expect(ManifestSchema.parse(manifest)).toEqual(manifest);
  });

  it('lehnt fremdes Format und unsichere DB-Namen ab', () => {
    expect(ManifestSchema.safeParse({ ...manifest, format: 2 }).success).toBe(false);
    expect(ManifestSchema.safeParse({ ...manifest, datenbankDatei: '../x.sqlite' }).success).toBe(false);
    expect(ManifestSchema.safeParse({ ...manifest, anlass: 'irgendwann' }).success).toBe(false);
  });

  it('verlangt für erstellt einen ISO-Zeitpunkt', () => {
    expect(ManifestSchema.safeParse({ ...manifest, erstellt: '2026-10-28T19:03:11+02:00' }).success).toBe(true);
    for (const erstellt of ['kaputt', '2026-10-28', '2026-13-45T25:00:00.000Z', '']) {
      expect(ManifestSchema.safeParse({ ...manifest, erstellt }).success, erstellt).toBe(false);
    }
  });

  it('bildet den Bestätigungstext TT.MM.JJJJ', () => {
    expect(bestaetigungFuer('2026-10-28')).toBe('28.10.2026');
  });
});
