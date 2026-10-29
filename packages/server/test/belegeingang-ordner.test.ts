import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Eingangsordner } from '../src/dienste/belegeingangOrdner';
import { pdfMitZeilen } from './belegPdf';
import { aufbauEingang, PNG } from './belegeingangHelfer';

let t: ReturnType<typeof aufbauEingang>;
afterEach(() => t.aufraeumen());

function einrichten() {
  t = aufbauEingang();
  const ordner = join(t.ordner, 'eingang');
  mkdirSync(ordner, { recursive: true });
  const uhr = { ms: Date.now() };
  return { ordner, uhr, waechter: new Eingangsordner(ordner, t.eingang, () => uhr.ms) };
}
/** Datei mit Änderungszeit `alterMs` vor jetzt. */
function lege(ordner: string, name: string, daten: Buffer, alterMs: number) {
  const pfad = join(ordner, name);
  writeFileSync(pfad, daten);
  const s = (Date.now() - alterMs) / 1000;
  utimesSync(pfad, s, s);
  return pfad;
}

describe('Eingangsordner', () => {
  it('beim Start: ältere Dateien werden übernommen und gelöscht, Quelle ordner', async () => {
    const { ordner, waechter } = einrichten();
    lege(ordner, 'rechnung.pdf', pdfMitZeilen(['Firma', 'Datum 01.04.2025', 'Total 20,00']), 120_000);
    expect(await waechter.durchlauf(true)).toEqual({ uebernommen: 1, doppelt: 0, abgelehnt: 0 });
    expect(readdirSync(ordner)).toEqual([]);
    expect(t.eingang.liste().eintraege[0]).toMatchObject({ dateiname: 'rechnung.pdf', quelle: 'ordner', status: 'erkannt' });
  });

  it('neue Dateien erst, wenn die Größe über zwei Durchläufe gleich bleibt', async () => {
    const { ordner, uhr, waechter } = einrichten();
    const pfad = lege(ordner, 'scan.png', PNG, 0);
    uhr.ms = Date.now() + 20_000;
    expect((await waechter.durchlauf()).uebernommen).toBe(0);
    appendFileSync(pfad, Buffer.from([1]));
    expect((await waechter.durchlauf()).uebernommen).toBe(0);
    expect((await waechter.durchlauf()).uebernommen).toBe(1);
    expect(existsSync(pfad)).toBe(false);
  });

  it('zu junge Dateien bleiben liegen, auch beim Start', async () => {
    const { ordner, waechter } = einrichten();
    lege(ordner, 'scan.png', PNG, 0);
    expect((await waechter.durchlauf(true)).uebernommen).toBe(0);
    expect(readdirSync(ordner)).toEqual(['scan.png']);
  });

  it('ungültige Dateien wandern mit Grund nach abgelehnt/', async () => {
    const { ordner, waechter } = einrichten();
    lege(ordner, 'notiz.txt', Buffer.from('hallo'), 120_000);
    expect(await waechter.durchlauf(true)).toEqual({ uebernommen: 0, doppelt: 0, abgelehnt: 1 });
    expect(readdirSync(join(ordner, 'abgelehnt')).sort()).toEqual(['notiz.txt', 'notiz.txt.txt']);
    expect(readFileSync(join(ordner, 'abgelehnt', 'notiz.txt.txt'), 'utf8')).toContain('Nur PDF, PNG, JPEG und E-Rechnungs-XML');
  });

  it('Duplikate werden gelöscht, Teil-Downloads und versteckte Dateien übersprungen', async () => {
    const { ordner, waechter } = einrichten();
    lege(ordner, 'a.png', PNG, 120_000);
    lege(ordner, 'b.png', PNG, 120_000);
    lege(ordner, 'c.pdf.part', PNG, 120_000);
    lege(ordner, '.versteckt.png', PNG, 120_000);
    expect(await waechter.durchlauf(true)).toEqual({ uebernommen: 1, doppelt: 1, abgelehnt: 0 });
    expect(readdirSync(ordner).sort()).toEqual(['.versteckt.png', 'c.pdf.part']);
    expect(t.eingang.anzahl()).toBe(1);
  });

  it('pausiert während einer Wiederherstellung', async () => {
    t = aufbauEingang();
    const ordner = join(t.ordner, 'eingang');
    mkdirSync(ordner, { recursive: true });
    const wartung = { an: true };
    const waechter = new Eingangsordner(ordner, t.eingang, () => Date.now(), () => wartung.an);
    lege(ordner, 'a.png', PNG, 120_000);
    expect(await waechter.durchlauf(true)).toEqual({ uebernommen: 0, doppelt: 0, abgelehnt: 0 });
    wartung.an = false;
    expect((await waechter.durchlauf(true)).uebernommen).toBe(1);
  });

  it('Pause mitten im Durchlauf: die Quelldatei bleibt liegen, weitere Dateien werden nicht angefasst', async () => {
    t = aufbauEingang();
    const ordner = join(t.ordner, 'eingang');
    mkdirSync(ordner, { recursive: true });
    const wartung = { an: false };
    const waechter = new Eingangsordner(ordner, t.eingang, () => Date.now(), () => wartung.an);
    const a = lege(ordner, 'a.png', PNG, 120_000);
    const b = lege(ordner, 'b.png', Buffer.concat([PNG, Buffer.from([1])]), 120_000);
    const echt = t.eingang.aufnehmen.bind(t.eingang);
    const spy = vi.spyOn(t.eingang, 'aufnehmen').mockImplementation(async (...args) => {
      const r = await echt(...args);
      wartung.an = true; // Wiederherstellung beginnt, während die Aufnahme noch läuft
      return r;
    });
    await waechter.durchlauf(true);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(existsSync(a)).toBe(true);
    expect(existsSync(b)).toBe(true);
  });

  it('eine nicht ablehnbare Datei blockiert die übrigen nicht', async () => {
    const { ordner, waechter } = einrichten();
    // „abgelehnt“ ist eine Datei: mkdir und rename scheitern.
    writeFileSync(join(ordner, 'abgelehnt'), 'blockiert');
    lege(ordner, 'a-notiz.txt', Buffer.from('hallo'), 120_000);
    lege(ordner, 'b.png', PNG, 120_000);
    const r = await waechter.durchlauf(true);
    expect(r.uebernommen).toBe(1);
    expect(existsSync(join(ordner, 'a-notiz.txt'))).toBe(true);
    expect(existsSync(join(ordner, 'b.png'))).toBe(false);
  });

  it('meldet jede Aufnahme über nachAenderung', async () => {
    t = aufbauEingang();
    const ordner = join(t.ordner, 'eingang');
    mkdirSync(ordner, { recursive: true });
    const nachAenderung = vi.fn();
    const waechter = new Eingangsordner(ordner, t.eingang, () => Date.now(), () => false, nachAenderung);
    lege(ordner, 'a.png', PNG, 120_000);
    lege(ordner, 'b.png', PNG, 120_000); // Duplikat
    await waechter.durchlauf(true);
    expect(nachAenderung).toHaveBeenCalledTimes(1);
  });
});
