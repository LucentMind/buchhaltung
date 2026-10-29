import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { spieleEin, type Einspielen } from '../src/sicherung/wiederherstellen';
import { PNG } from './belegeingangHelfer';
import { anzahlBuchungen, buche, dienst, haengeAn, PDF2, umgebung, type Umgebung } from './sicherungHelfer';

let u: Umgebung;
let archiv: string;
beforeEach(async () => {
  u = await umgebung();
  await haengeAn(u.app, await buche(u.app));
  const s = dienst(u);
  s.zielordnerSetzen(u.zielOrdner);
  archiv = (await s.sichern()).datei;
  u.uhr.ms += 60_000;
  await haengeAn(u.app, await buche(u.app), PDF2);
  writeFileSync(join(u.datenOrdner, 'exports', 'neu.txt'), 'neu');
});
afterEach(async () => u.aufraeumen());

describe('Wiederherstellen', () => {
  it('zeigt eine Vorschau mit Gegenüberstellung und Warnung', async () => {
    const v = await dienst(u).vorbereitenAusZiel(archiv);
    expect(v.id).toMatch(/^[0-9a-f]{16}$/);
    expect(v).toMatchObject({ quelle: archiv, erstelltDatum: '2026-10-28', anlass: 'manuell', sperrgrund: null, befunde: [] });
    expect(v.archiv.jahre.find((j) => j.jahr === 2026)?.buchungen).toBe(1);
    expect(v.aktuell.jahre.find((j) => j.jahr === 2026)?.buchungen).toBe(2);
    expect(v.archiv.belege).toBe(1);
    expect(v.aktuell.belege).toBe(2);
    expect(v.warnungen).toContain('Änderungen seit 28.10.2026 gehen verloren.');
  });

  it('verlangt das Datum als Bestätigung und stellt dann ohne Neustart wieder her', async () => {
    const s = dienst(u);
    const beendeAlle = vi.spyOn(u.app.dienste.agent, 'beendeAlle');
    const zaehle = u.db.prepare('SELECT COUNT(*) AS n FROM buchung');
    const v = await s.vorbereitenAusZiel(archiv);
    await expect(s.ausfuehren(v.id, '27.10.2026')).rejects.toMatchObject({ code: 'BESTAETIGUNG' });
    const status = await s.ausfuehren(v.id, '28.10.2026');
    expect((zaehle.get() as { n: number }).n).toBe(1);
    expect(readdirSync(join(u.datenOrdner, 'belege'))).toHaveLength(1);
    expect(existsSync(join(u.datenOrdner, 'exports', 'neu.txt'))).toBe(false);
    expect(beendeAlle).toHaveBeenCalled();
    expect(status.wartung).toBe(false);
    expect(status.wiederherstellungen).toEqual([{ zeitpunkt: new Date(u.uhr.ms).toISOString(), quelle: archiv, quelleErstellt: v.erstellt, sicherheitssicherung: 'sicherungen/vor-wiederherstellung-2026-10-28T180411.zip' }]);
    expect(existsSync(join(u.datenOrdner, 'sicherungen', 'vor-wiederherstellung-2026-10-28T180411.zip'))).toBe(true);
    expect(readdirSync(join(u.datenOrdner, '.wiederherstellung'))).toEqual([]);
    expect(s.geaendertSeitSicherung()).toBe(true);
    await expect(s.ausfuehren(v.id, '28.10.2026')).rejects.toMatchObject({ code: 'NICHT_GEFUNDEN' });
  });

  it('hält die Belegeingang-Warteschlange vor dem Einspielen an und räumt danach auf', async () => {
    const s = dienst(u);
    const reihenfolge: string[] = [];
    vi.spyOn(u.app.dienste.belegeingang, 'anhalten').mockImplementation(() => void reihenfolge.push('anhalten'));
    vi.spyOn(u.app.dienste.belegeingang, 'beimStart').mockImplementation(() => (reihenfolge.push('beimStart'), 0));
    const echt = s.einspielen;
    s.einspielen = async (...a: Parameters<typeof echt>) => (reihenfolge.push('einspielen'), echt(...a));
    const v = await s.vorbereitenAusZiel(archiv);
    await s.ausfuehren(v.id, '28.10.2026');
    expect(reihenfolge).toEqual(['anhalten', 'einspielen', 'beimStart']);
  });

  it('setzt hängende Belegeingang-Zeilen auch zurück, wenn das Einspielen nichts geändert hat', async () => {
    const s = dienst(u);
    const e = await u.app.dienste.belegeingang.aufnehmen('foto.png', PNG, 'ablage', { ohneClaude: true });
    if (e.art !== 'aufgenommen') throw new Error('Testdaten');
    u.db.prepare(`UPDATE beleg_eingang SET status = 'wird_gelesen' WHERE id = ?`).run(e.eintrag.id);
    const v = await s.vorbereitenAusZiel(archiv);
    mkdirSync(join(u.datenOrdner, '.wiederherstellung', v.id, 'alt'));
    await expect(s.ausfuehren(v.id, '28.10.2026')).rejects.toMatchObject({ code: 'WIEDERHERSTELLUNG_FEHLGESCHLAGEN' });
    expect(u.app.dienste.belegeingang.eintrag(e.eintrag.id)).toMatchObject({ status: 'nicht_erkannt', hinweis: 'Lesen unterbrochen' });
  });

  it('nimmt ein hochgeladenes Archiv an und lehnt Unsinn ab', async () => {
    const s = dienst(u);
    const v = await s.vorbereitenAusUpload(Readable.from(readFileSync(join(u.zielOrdner, archiv))), 'meine-sicherung.zip');
    expect(v.quelle).toBe('meine-sicherung.zip');
    s.verwerfen(v.id);
    expect(() => s.verwerfen(v.id)).toThrow('nicht gefunden');
    await expect(s.vorbereitenAusUpload(Readable.from(Buffer.from('kein zip')), 'x.zip')).rejects.toMatchObject({ code: 'ARCHIV_UNGUELTIG' });
    expect(readdirSync(join(u.datenOrdner, '.wiederherstellung'))).toEqual([]);
  });

  it('spielt bei Fehler in der DB-Kopie die Sicherheitssicherung ein', async () => {
    const s = dienst(u);
    const echt = s.einspielen;
    let erster = true;
    s.einspielen = async (k: Einspielen, neu: string, dbDatei: string, alt: string) => {
      if (erster) {
        erster = false;
        return spieleEin({ ...k, dbPfad: join(u.wurzel, 'gibt-es-nicht', 'x.sqlite') }, neu, dbDatei, alt);
      }
      return echt(k, neu, dbDatei, alt);
    };
    const v = await s.vorbereitenAusZiel(archiv);
    await expect(s.ausfuehren(v.id, '28.10.2026')).rejects.toThrow('der vorherige Stand ist wieder eingespielt');
    expect(anzahlBuchungen(u.db)).toBe(2);
    expect(existsSync(join(u.datenOrdner, 'exports', 'neu.txt'))).toBe(true);
    expect(readdirSync(join(u.datenOrdner, 'belege'))).toHaveLength(2);
    expect(s.wartung).toBe(false);
  });

  it('verbraucht die Vorbereitung bei Fehlschlag, ohne den Ordner zu löschen', async () => {
    const s = dienst(u);
    const echt = s.einspielen;
    let erster = true;
    s.einspielen = async (k: Einspielen, neu: string, dbDatei: string, alt: string) => {
      if (erster) {
        erster = false;
        throw new Error('kaputt');
      }
      return echt(k, neu, dbDatei, alt);
    };
    const v = await s.vorbereitenAusZiel(archiv);
    await expect(s.ausfuehren(v.id, '28.10.2026')).rejects.toThrow('der vorherige Stand ist wieder eingespielt');
    expect(s.wartung).toBe(false);
    await expect(s.ausfuehren(v.id, '28.10.2026')).rejects.toMatchObject({ code: 'NICHT_GEFUNDEN', status: 404 });
    expect(s.wartung).toBe(false);
    expect(existsSync(join(u.datenOrdner, '.wiederherstellung', v.id))).toBe(true);
    expect(anzahlBuchungen(u.db)).toBe(2);
  });

  it('spielt keinen Rückfall ein, wenn das Einspielen nachweislich nichts geändert hat', async () => {
    const s = dienst(u);
    const echt = s.einspielen;
    const einspielen = vi.fn(echt);
    s.einspielen = einspielen;
    const v = await s.vorbereitenAusZiel(archiv);
    // Ein vorhandener Ablageordner lässt spieleEin vor jeder Änderung abbrechen.
    mkdirSync(join(u.datenOrdner, '.wiederherstellung', v.id, 'alt'));
    const fehler = await s.ausfuehren(v.id, '28.10.2026').catch((e: unknown) => e);
    expect(fehler).toMatchObject({ code: 'WIEDERHERSTELLUNG_FEHLGESCHLAGEN', status: 500 });
    expect((fehler as Error).message).toMatch(/existiert bereits.*es wurde nichts geändert/);
    expect((fehler as Error).message).not.toMatch(/wieder eingespielt/);
    expect(einspielen).toHaveBeenCalledTimes(1);
    expect(s.wartung).toBe(false);
    expect(anzahlBuchungen(u.db)).toBe(2);
    expect(existsSync(join(u.datenOrdner, 'exports', 'neu.txt'))).toBe(true);
    await expect(s.ausfuehren(v.id, '28.10.2026')).rejects.toMatchObject({ code: 'NICHT_GEFUNDEN', status: 404 });
  });

  it('hebt Entsperrungen nach dem Wiederherstellen und nach einem Rückfall auf, sonst nicht', async () => {
    const s = dienst(u);
    const aufheben = vi.spyOn(u.app.dienste.jahre, 'alleEntsperrungenAufheben');
    const echt = s.einspielen;
    // Fehlschlag ohne Änderung: kein Rückfall, nichts aufzuheben.
    const v1 = await s.vorbereitenAusZiel(archiv);
    mkdirSync(join(u.datenOrdner, '.wiederherstellung', v1.id, 'alt'));
    await expect(s.ausfuehren(v1.id, '28.10.2026')).rejects.toMatchObject({ code: 'WIEDERHERSTELLUNG_FEHLGESCHLAGEN' });
    expect(aufheben).not.toHaveBeenCalled();
    // Fehlschlag mit Rückfall.
    let erster = true;
    s.einspielen = async (k: Einspielen, neu: string, dbDatei: string, alt: string) => {
      if (erster) {
        erster = false;
        throw new Error('kaputt');
      }
      return echt(k, neu, dbDatei, alt);
    };
    const v2 = await s.vorbereitenAusZiel(archiv);
    await expect(s.ausfuehren(v2.id, '28.10.2026')).rejects.toThrow('der vorherige Stand ist wieder eingespielt');
    expect(aufheben).toHaveBeenCalledTimes(1);
    // Erfolg.
    s.einspielen = echt;
    u.uhr.ms += 1000;
    const v3 = await s.vorbereitenAusZiel(archiv);
    await s.ausfuehren(v3.id, '28.10.2026');
    expect(aufheben).toHaveBeenCalledTimes(2);
  });

  it('meldet Erfolg, auch wenn das Aufräumen des Vorbereitungsordners scheitert', async () => {
    const s = dienst(u);
    s.ordnerLoeschen = () => { throw new Error('EBUSY'); };
    const v = await s.vorbereitenAusZiel(archiv);
    const status = await s.ausfuehren(v.id, '28.10.2026');
    expect(status.wiederherstellungen).toHaveLength(1);
    expect(status.pruefung).toBeNull();
    expect(anzahlBuchungen(u.db)).toBe(1);
    await expect(s.ausfuehren(v.id, '28.10.2026')).rejects.toMatchObject({ code: 'NICHT_GEFUNDEN', status: 404 });
    expect(s.wartung).toBe(false);
  });

  it('weist verwerfen und sichern während der Wiederherstellung mit 503 ab', async () => {
    const s = dienst(u);
    const echt = s.einspielen;
    let frei!: () => void;
    const warte = new Promise<void>((r) => { frei = r; });
    let drin!: () => void;
    const istDrin = new Promise<void>((r) => { drin = r; });
    s.einspielen = async (k: Einspielen, neu: string, dbDatei: string, alt: string) => {
      drin();
      await warte;
      return echt(k, neu, dbDatei, alt);
    };
    const v = await s.vorbereitenAusZiel(archiv);
    const lauf = s.ausfuehren(v.id, '28.10.2026');
    await istDrin;
    expect(s.wartung).toBe(true);
    expect(() => s.verwerfen(v.id)).toThrow(expect.objectContaining({ code: 'WARTUNG', status: 503 }));
    await expect(s.sichern()).rejects.toMatchObject({ code: 'WARTUNG', status: 503 });
    await expect(s.sicherheitssicherung('vor_import_ersetzen')).rejects.toMatchObject({ code: 'WARTUNG', status: 503 });
    frei();
    await lauf;
    expect(s.wartung).toBe(false);
  });

  it('ändert nichts, wenn die Sicherheitssicherung scheitert', async () => {
    const s = dienst(u);
    const einspielen = vi.fn();
    s.einspielen = einspielen;
    rmSync(join(u.datenOrdner, 'sicherungen'), { recursive: true, force: true });
    writeFileSync(join(u.datenOrdner, 'sicherungen'), 'blockiert');
    const v = await s.vorbereitenAusZiel(archiv);
    await expect(s.ausfuehren(v.id, '28.10.2026')).rejects.toMatchObject({ code: 'SICHERHEITSSICHERUNG' });
    expect(einspielen).not.toHaveBeenCalled();
    expect(anzahlBuchungen(u.db)).toBe(2);
    expect(s.wartung).toBe(false);
  });

  it('bleibt im Wartungsmodus, wenn auch der Rückfall scheitert', async () => {
    const s = dienst(u);
    s.einspielen = async () => { throw new Error('kaputt'); };
    const v = await s.vorbereitenAusZiel(archiv);
    await expect(s.ausfuehren(v.id, '28.10.2026')).rejects.toMatchObject({ code: 'WIEDERHERSTELLUNG_FEHLGESCHLAGEN' });
    expect(s.wartung).toBe(true);
    expect(s.status().letzterFehler?.nachricht).toMatch(/Notweg/);
  });

  it('sperrt ohne DB-Datei', async () => {
    const app = buildApp({ db: u.db, datenOrdner: u.datenOrdner });
    const s = app.dienste.sicherung!;
    const v = await s.vorbereitenAusZiel(archiv);
    expect(v.sperrgrund).toMatch(/In-Memory/);
    await expect(s.ausfuehren(v.id, '28.10.2026')).rejects.toMatchObject({ code: 'WIEDERHERSTELLUNG_GESPERRT' });
    s.verwerfen(v.id);
  });
});
