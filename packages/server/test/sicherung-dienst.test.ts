import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leseManifest } from '../src/sicherung/archiv';
import { alsAppFehler } from '../src/sicherung/dienst';
import { STATUS_DATEI } from '../src/sicherung/status';
import { buche, dienst, haengeAn, START, umgebung, type Umgebung } from './sicherungHelfer';

/** Haken vor statSync des Produktivcodes (ESM-Import von node:fs); null = unverändert. */
const statHaken = vi.hoisted(() => ({ vorher: null as ((pfad: string) => void) | null }));
vi.mock('node:fs', async (importOriginal) => {
  const echt = await importOriginal<typeof import('node:fs')>();
  const statSync = ((pfad: Parameters<typeof echt.statSync>[0], ...rest: unknown[]) => {
    statHaken.vorher?.(String(pfad));
    return (echt.statSync as (...a: unknown[]) => unknown)(pfad, ...rest);
  }) as typeof echt.statSync;
  return { ...echt, statSync };
});

let u: Umgebung;
beforeEach(async () => { u = await umgebung(); });
afterEach(async () => {
  statHaken.vorher = null;
  await u.aufraeumen();
});

const archive = () => readdirSync(u.zielOrdner).filter((n) => n.endsWith('.zip')).sort();
const spaeter = (ms = 60_000) => { u.uhr.ms += ms; };

describe('Zielordner', () => {
  it('prüft den Pfad und speichert ihn in sicherung.json', () => {
    const s = dienst(u);
    expect(() => s.zielordnerSetzen('relativ/pfad')).toThrow('absoluten Pfad');
    expect(() => s.zielordnerSetzen(join(u.wurzel, 'fehlt'))).toThrow('existiert nicht');
    expect(() => s.zielordnerSetzen(join(u.datenOrdner, 'exports'))).toThrow('nicht im Datenordner');
    expect(() => s.zielordnerSetzen(u.wurzel)).toThrow('nicht im Datenordner');
    expect(s.zielordnerSetzen(u.zielOrdner)).toMatchObject({ zielordner: u.zielOrdner, zielErreichbar: true });
    expect(JSON.parse(readFileSync(join(u.datenOrdner, STATUS_DATEI), 'utf8')).zielordner).toBe(u.zielOrdner);
    expect(s.zielordnerSetzen('  ').zielordner).toBeNull();
  });
});

describe('Sichern', () => {
  it('meldet fehlenden und nicht erreichbaren Zielordner', async () => {
    const s = dienst(u);
    await expect(s.sichern()).rejects.toMatchObject({ code: 'KEIN_ZIEL' });
    expect(s.status().letzterFehler?.nachricht).toBe('Kein Zielordner eingerichtet');
    s.zielordnerSetzen(u.zielOrdner);
    rmSync(u.zielOrdner, { recursive: true });
    await expect(s.sichern()).rejects.toMatchObject({ code: 'ZIEL_NICHT_ERREICHBAR' });
    expect(s.status().zielErreichbar).toBe(false);
  });

  it('sichert ins Ziel, setzt den Status und nummeriert in derselben Sekunde', async () => {
    const s = dienst(u);
    s.zielordnerSetzen(u.zielOrdner);
    const lauf = await s.sichern();
    expect(lauf).toMatchObject({ datei: 'buchhaltung-2026-10-28T180311.zip', anlass: 'manuell', zeitpunkt: new Date(START).toISOString(), befunde: [] });
    await s.sichern();
    expect(archive()).toEqual(['buchhaltung-2026-10-28T180311-2.zip', 'buchhaltung-2026-10-28T180311.zip']);
    expect(s.status()).toMatchObject({ letzterFehler: null, laeuft: false, pruefung: { art: 'voll', befunde: [] } });
  });

  it('stößt automatisch nur bei Änderungen an und merkt höchstens einen Lauf vor', async () => {
    const s = dienst(u);
    s.zielordnerSetzen(u.zielOrdner);
    s.anstossen('bankimport');
    await s.leerlauf();
    expect(archive()).toEqual([]);
    const laufend = s.sichern();
    // Der Lauf beginnt erst im nächsten Durchgang der Ereignisschleife; danach ändert sich etwas.
    await new Promise((r) => setImmediate(r));
    spaeter();
    s.aenderungMerken();
    s.anstossen('bankimport');
    s.anstossen('bankimport');
    s.anstossen('jahresabschluss');
    await laufend;
    await s.leerlauf();
    expect(archive()).toHaveLength(2);
    s.anstossen('bankimport');
    await s.leerlauf();
    expect(archive()).toHaveLength(2);
    expect((await leseManifest(join(u.zielOrdner, archive()[1]!))).anlass).toBe('bankimport');
  });

  it('wendet die Aufbewahrung an und räumt alte Temp-Reste im Ziel weg', async () => {
    const s = dienst(u);
    s.zielordnerSetzen(u.zielOrdner);
    for (let t = 1; t <= 11; t++) writeFileSync(join(u.zielOrdner, `buchhaltung-2026-10-${String(t).padStart(2, '0')}T100000.zip`), '');
    writeFileSync(join(u.zielOrdner, 'notiz.txt'), 'fremd');
    const altTmp = join(u.zielOrdner, '.buchhaltung-2026-09-01T100000.zip.tmp');
    const neuTmp = join(u.zielOrdner, '.buchhaltung-2026-10-28T170000.zip.tmp');
    writeFileSync(altTmp, '');
    writeFileSync(neuTmp, '');
    utimesSync(altTmp, new Date(START - 2 * 86_400_000), new Date(START - 2 * 86_400_000));
    utimesSync(neuTmp, new Date(START - 3_600_000), new Date(START - 3_600_000));
    await s.sichern();
    expect(existsSync(join(u.zielOrdner, 'buchhaltung-2026-10-01T100000.zip'))).toBe(false);
    expect(existsSync(join(u.zielOrdner, 'buchhaltung-2026-10-02T100000.zip'))).toBe(false);
    expect(existsSync(join(u.zielOrdner, 'buchhaltung-2026-10-03T100000.zip'))).toBe(true);
    expect(existsSync(join(u.zielOrdner, 'notiz.txt'))).toBe(true);
    expect(existsSync(altTmp)).toBe(false);
    expect(existsSync(neuTmp)).toBe(true);
  });

  it('meldet die Sicherung als erfolgreich, auch wenn das Aufräumen im Ziel scheitert', async () => {
    const s = dienst(u);
    s.zielordnerSetzen(u.zielOrdner);
    for (let t = 1; t <= 12; t++) writeFileSync(join(u.zielOrdner, `buchhaltung-2026-10-${String(t).padStart(2, '0')}T100000.zip`), '');
    const altTmp = join(u.zielOrdner, '.buchhaltung-2026-09-01T100000.zip.tmp');
    writeFileSync(altTmp, '');
    utimesSync(altTmp, new Date(START - 2 * 86_400_000), new Date(START - 2 * 86_400_000));
    const gesperrt = new Set([join(u.zielOrdner, 'buchhaltung-2026-10-01T100000.zip'), altTmp]);
    s.dateiLoeschen = (pfad) => {
      if (gesperrt.has(pfad)) throw Object.assign(new Error('gesperrt'), { code: 'EBUSY' });
      rmSync(pfad, { force: true });
    };
    const lauf = await s.sichern();
    expect(s.status()).toMatchObject({ letzteSicherung: lauf, letzterFehler: null });
    expect(existsSync(join(u.zielOrdner, 'buchhaltung-2026-10-01T100000.zip'))).toBe(true);
    expect(existsSync(join(u.zielOrdner, 'buchhaltung-2026-10-02T100000.zip'))).toBe(false);
    expect(existsSync(join(u.zielOrdner, 'buchhaltung-2026-10-03T100000.zip'))).toBe(false);
    expect(existsSync(altTmp)).toBe(true);
  });

  it('sichert beim Herunterfahren nur nach Änderungen und hält das Zeitlimit', async () => {
    const s = dienst(u);
    s.zielordnerSetzen(u.zielOrdner);
    await s.beimHerunterfahren();
    expect(archive()).toEqual([]);
    spaeter();
    s.aenderungMerken();
    await s.beimHerunterfahren();
    expect(archive()).toHaveLength(1);
    expect((await leseManifest(join(u.zielOrdner, archive()[0]!))).anlass).toBe('herunterfahren');
    spaeter();
    s.aenderungMerken();
    await s.beimHerunterfahren(0);
    expect(s.status().letzterFehler?.nachricht).toBe('Zeitlimit beim Herunterfahren überschritten');
    await s.leerlauf();
  });

  it('legt Sicherheitssicherungen lokal und als Kopie im Ziel ab', async () => {
    const s = dienst(u);
    s.zielordnerSetzen(u.zielOrdner);
    expect(await s.sicherheitssicherung('vor_import_ersetzen')).toBe('sicherungen/vor-import-ersetzen-2026-10-28T180311.zip');
    expect(existsSync(join(u.datenOrdner, 'sicherungen', 'vor-import-ersetzen-2026-10-28T180311.zip'))).toBe(true);
    expect(archive()).toEqual(['buchhaltung-2026-10-28T180311.zip']);
  });
});

describe('alsAppFehler', () => {
  const fsFehler = (code: string, pfad?: string, ziel?: string) => Object.assign(new Error(`${code}: kaputt`), { code, path: pfad, dest: ziel });

  it('meldet Dateisystemfehler nur im Zielordner als ZIEL_NICHT_ERREICHBAR', () => {
    const ziel = join('C:', 'ziel');
    for (const code of ['ENOENT', 'EACCES', 'EPERM']) {
      expect(alsAppFehler(fsFehler(code, join(ziel, 'x.zip')), ziel)).toMatchObject({ code: 'ZIEL_NICHT_ERREICHBAR', status: 409 });
      expect(alsAppFehler(fsFehler(code, join('C:', 'daten', 'tmp'), join(ziel, 'x.zip')), ziel)).toMatchObject({ code: 'ZIEL_NICHT_ERREICHBAR' });
      expect(alsAppFehler(fsFehler(code, join('C:', 'daten', 'belege', 'a.pdf')), ziel)).toMatchObject({ code: 'SICHERUNG_FEHLGESCHLAGEN', status: 500, message: `Sicherung fehlgeschlagen: ${code}: kaputt` });
      expect(alsAppFehler(fsFehler(code), ziel)).toMatchObject({ code: 'SICHERUNG_FEHLGESCHLAGEN' });
      expect(alsAppFehler(fsFehler(code, join(ziel, 'x.zip')), null)).toMatchObject({ code: 'SICHERUNG_FEHLGESCHLAGEN' });
    }
  });
});

describe('Prüfen, Archive, Aufräumen', () => {
  it('prüft beim Start schnell und auf Knopfdruck voll', async () => {
    const s = dienst(u);
    await haengeAn(u.app, await buche(u.app));
    writeFileSync(join(u.datenOrdner, 'belege', `${'a'.repeat(64)}.pdf`), 'verwaist');
    expect(s.startpruefung()).toMatchObject({ art: 'start', befunde: [] });
    expect(s.pruefen().befunde.map((b) => b.code)).toEqual(['BELEGDATEI_VERWAIST']);
    expect(s.verwaisteEntfernen(u.app.dienste.belege)).toEqual({ entfernt: 1 });
    expect(s.status().pruefung?.befunde).toEqual([]);
  });

  it('listet Archive mit Manifest, neueste zuerst, und prüft sie', async () => {
    const s = dienst(u);
    s.zielordnerSetzen(u.zielOrdner);
    await s.sichern();
    writeFileSync(join(u.zielOrdner, 'buchhaltung-2026-01-01T000000.zip'), 'kein zip');
    const liste = await s.archive();
    expect(liste.map((a) => [a.name, a.lesbar, a.anlass])).toEqual([['buchhaltung-2026-10-28T180311.zip', true, 'manuell'], ['buchhaltung-2026-01-01T000000.zip', false, null]]);
    expect(await s.archivPruefen('buchhaltung-2026-10-28T180311.zip')).toEqual({ name: 'buchhaltung-2026-10-28T180311.zip', befunde: [], sperrgrund: null });
    expect((await s.archivPruefen('buchhaltung-2026-01-01T000000.zip')).sperrgrund).toMatch(/Archiv nicht lesbar/);
    await expect(s.archivPruefen('../daten/buchhaltung.sqlite')).rejects.toMatchObject({ code: 'NICHT_GEFUNDEN' });
    expect(readdirSync(join(u.datenOrdner, '.wiederherstellung'))).toEqual([]);
  });

  it('überspringt Archive, die beim Auflisten verschwinden', async () => {
    const s = dienst(u);
    s.zielordnerSetzen(u.zielOrdner);
    await s.sichern();
    const weg = join(u.zielOrdner, 'buchhaltung-2026-01-01T000000.zip');
    writeFileSync(weg, 'kein zip');
    // Zwischen readdirSync und statSync gelöscht (etwa durch die Synchronisierung).
    statHaken.vorher = (pfad) => {
      if (pfad === weg) rmSync(weg, { force: true });
    };
    expect((await s.archive()).map((a) => a.name)).toEqual(['buchhaltung-2026-10-28T180311.zip']);
  });

  it('räumt beim Start alte Temp- und Wiederherstellungsordner weg', () => {
    const s = dienst(u);
    const alt = join(u.datenOrdner, '.wiederherstellung', 'alt');
    const frisch = join(u.datenOrdner, '.wiederherstellung', 'frisch');
    const tmp = join(u.datenOrdner, '.sicherung-tmp', 'x');
    for (const p of [alt, frisch, tmp]) mkdirSync(p, { recursive: true });
    utimesSync(alt, new Date(START - 2 * 86_400_000), new Date(START - 2 * 86_400_000));
    utimesSync(frisch, new Date(START - 3_600_000), new Date(START - 3_600_000));
    s.aufraeumen();
    expect(existsSync(alt)).toBe(false);
    expect(existsSync(frisch)).toBe(true);
    expect(existsSync(tmp)).toBe(false);
  });

  it('räumt beim Start best effort: eine gesperrte Datei verhindert weder den Start noch das Aufräumen der übrigen', () => {
    const s = dienst(u);
    const gesperrt = join(u.datenOrdner, '.sicherung-tmp', 'gesperrt');
    const frei = join(u.datenOrdner, '.sicherung-tmp', 'frei');
    for (const p of [gesperrt, frei]) mkdirSync(p, { recursive: true });
    s.ordnerLoeschen = (pfad) => {
      if (pfad === gesperrt) throw new Error('EBUSY');
      rmSync(pfad, { recursive: true, force: true });
    };
    expect(() => s.aufraeumen()).not.toThrow();
    expect(existsSync(gesperrt)).toBe(true);
    expect(existsSync(frei)).toBe(false);
  });

  it('weist einen abgeschnittenen Upload mit 413 ab und entfernt ihn', async () => {
    const s = dienst(u);
    await expect(s.vorbereitenAusUpload(Readable.from([Buffer.from('zip')]), 'x.zip', () => true)).rejects.toMatchObject({ code: 'DATEI_ZU_GROSS', status: 413 });
    expect(readdirSync(join(u.datenOrdner, '.wiederherstellung'))).toEqual([]);
  });

  it('schreibt gemerkte Änderungen spätestens beim Schließen', () => {
    const s = dienst(u);
    s.aenderungMerken();
    s.schliessen();
    expect(JSON.parse(readFileSync(join(u.datenOrdner, STATUS_DATEI), 'utf8')).letzteAenderung).toBe(new Date(START).toISOString());
  });
});
