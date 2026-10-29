import type { FastifyInstance } from 'fastify';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { STANDJAHR_HINWEIS } from '../src/dienste/abschluss';
import { elsterAuswertung } from '../src/export/tabellen';
import { testDb } from './helfer';

let app: FastifyInstance;
let ordner: string;
const buche = async (datum: string, bruttoCent: number, gegenkonto: string, richtung: 'ausgabe' | 'einnahme', steuerschluessel: string) => {
  const res = await app.inject({ method: 'POST', url: '/api/buchungen', payload: { art: 'einfach', vorlageId: null, datum, text: 'x', richtung, bruttoCent, finanzkonto: '1200', gegenkonto, steuerschluessel } });
  expect(res.statusCode).toBe(201);
};

beforeEach(async () => {
  ordner = mkdtempSync(join(tmpdir(), 'elster-'));
  const db = testDb();
  db.prepare("INSERT INTO konto (nummer, name, typ) VALUES ('4930', 'Bürobedarf', 'aufwand')").run();
  app = buildApp({ db, datenOrdner: ordner });
  await app.ready();
  await buche('2025-03-01', 119_000, '8400', 'einnahme', 'UST19');
  await buche('2025-04-01', 11_900, '4930', 'ausgabe', 'VST19');
  await buche('2025-05-01', 10_000, '4930', 'ausgabe', 'IGE19');
});
afterEach(async () => {
  await app.close();
  rmSync(ordner, { recursive: true, force: true });
});

describe('ELSTER-Ausfüllhilfen', () => {
  it('Umsatzsteuer aus den Buchungen', async () => {
    const h = (await app.inject({ method: 'GET', url: '/api/elster/ust/2025' })).json();
    const copy = (s: string) => h.felder.find((f: { schluessel: string }) => f.schluessel === s)?.copy;
    expect(copy('ust.umsatz19')).toBe('1000');
    expect(copy('ust.vorsteuer')).toBe('19,00');
    expect(copy('ust.igErwerb19')).toBe('100');
    expect(copy('ust.vorsteuerIgErwerb')).toBe('19,00');
    expect(copy('ust.verbleibend')).toBe('171,00');
  });

  it('Vorsteuer 7 % von 1571 in der Vorsteuer', async () => {
    await buche('2025-06-01', 10_700, '4930', 'ausgabe', 'VST7');
    const h = (await app.inject({ method: 'GET', url: '/api/elster/ust/2025' })).json();
    const feld = (s: string) => h.felder.find((f: { schluessel: string }) => f.schluessel === s);
    expect(feld('ust.vorsteuer')).toMatchObject({ copy: '26,00' });
    expect(feld('ust.vorsteuer').herleitung).toMatch(/1571/);
  });

  it('Reverse Charge EU (Kz 846/847) und Drittland (Kz 852/853) getrennt, Vorsteuer § 13b in Kz 467', async () => {
    await buche('2025-06-01', 10_000, '4806', 'ausgabe', 'RC19_EU');
    await buche('2025-06-02', 1_850, '4806', 'ausgabe', 'RC19_DRITT');
    const h = (await app.inject({ method: 'GET', url: '/api/elster/ust/2025' })).json();
    const feld = (s: string) => h.felder.find((f: { schluessel: string }) => f.schluessel === s);
    expect(feld('ust.rc13b')).toMatchObject({ kennzahl: '846', copy: '100' });
    expect(feld('ust.rc13bSteuer')).toMatchObject({ kennzahl: '847', copy: '19,00' });
    expect(feld('ust.rc13bDritt')).toMatchObject({ kennzahl: '852', copy: '18', geprueft: false });
    expect(feld('ust.rc13bDrittSteuer')).toMatchObject({ kennzahl: '853', copy: '3,52', geprueft: false });
    expect(feld('ust.vorsteuer13b')).toMatchObject({ kennzahl: '467', copy: '22,52' });
    expect(feld('ust.verbleibend').copy).toBe('171,00');
  });

  it('Kz 847 zeigt die gebuchte Steuer, wenn sie um einen Cent von BMG × 19 % abweicht', async () => {
    await buche('2025-06-01', 1_850, '4806', 'ausgabe', 'RC19_EU');
    await buche('2025-06-02', 1_850, '4806', 'ausgabe', 'RC19_EU');
    const h = (await app.inject({ method: 'GET', url: '/api/elster/ust/2025' })).json();
    const feld = (s: string) => h.felder.find((f: { schluessel: string }) => f.schluessel === s);
    expect(feld('ust.rc13b')).toMatchObject({ kennzahl: '846', wertCent: 3_700 });
    expect(feld('ust.rc13bSteuer')).toMatchObject({ kennzahl: '847', wertCent: 704, copy: '7,04' });
    expect(feld('ust.rc13bSteuer').herleitung).toMatch(/gebucht auf 1787 für RC19_EU: 7,04 €.*19 % aus 37,00 € = 7,03 €/);
  });

  it('Körperschaft- und Gewerbesteuer aus der Steuerherleitung', async () => {
    const kst = (await app.inject({ method: 'GET', url: '/api/elster/kst/2025' })).json();
    expect(kst.felder[0]).toMatchObject({ schluessel: 'kst.jahresergebnis', copy: '800,00' });
    const gewst = (await app.inject({ method: 'GET', url: '/api/elster/gewst/2025' })).json();
    expect(gewst.felder[0]).toMatchObject({ schluessel: 'gewst.gewinn', zeile: '39', copy: '800,00' });
  });

  it('Jahr bis zum Standjahr des Verlustvortrags: Hinweis in den Warnungen, danach nicht', async () => {
    const setze = async (standJahr: number) => expect((await app.inject({ method: 'PUT', url: '/api/einstellungen', payload: { hebesatzProzent: 400, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: standJahr } })).statusCode).toBe(200);
    await setze(2025);
    for (const art of ['kst', 'gewst']) {
      const h = (await app.inject({ method: 'GET', url: `/api/elster/${art}/2025` })).json();
      expect(h.warnungen).toContain(STANDJAHR_HINWEIS);
    }
    await setze(2024);
    for (const art of ['kst', 'gewst']) {
      const h = (await app.inject({ method: 'GET', url: `/api/elster/${art}/2025` })).json();
      expect(h.warnungen).not.toContain(STANDJAHR_HINWEIS);
    }
  });

  it('KSt: nicht abziehbare Steuern je Konto in Anlage GK Zeilen 81, 82, 84', async () => {
    await buche('2025-07-01', 30_000, '2200', 'ausgabe', 'KEIN');
    await buche('2025-07-02', 1_650, '2208', 'ausgabe', 'KEIN');
    await buche('2025-07-03', 35_000, '4320', 'ausgabe', 'KEIN');
    const kst = (await app.inject({ method: 'GET', url: '/api/elster/kst/2025' })).json();
    const feld = (s: string) => kst.felder.find((f: { schluessel: string }) => f.schluessel === s);
    expect(feld('kst.kst')).toMatchObject({ seite: '3 - Außerbilanzielle Korrekturen', zeile: '81', copy: '300,00', aktion: 'eintragen' });
    expect(feld('kst.solz')).toMatchObject({ zeile: '82', copy: '16,50' });
    expect(feld('kst.gewst')).toMatchObject({ zeile: '84', copy: '350,00' });
    expect(feld('kst.einkuenfte')).toMatchObject({ zeile: '300', aktion: 'pruefen' });
  });

  it('PDF-Tabellen je ELSTER-Seite, Einstieg vor der ersten', async () => {
    const a = elsterAuswertung((await app.inject({ method: 'GET', url: '/api/elster/gewst/2025' })).json());
    expect(a.tabellen.map((t) => t.titel)).toEqual(['Gewerbesteuererklärung › 6 - Gewinn aus Gewerbebetrieb', 'Nicht in ELSTER (setzt das Finanzamt fest)']);
    expect(a.tabellen[0]?.vortext).toMatch(/^Mein ELSTER › Von Unternehmern häufig verwendet › Gewerbesteuererklärung/);
    expect(a.tabellen[0]?.zeilen[0]?.zellen).toEqual(['39', 'Gewinn aus Gewerbebetrieb vor Anwendung des § 7 Satz 4 GewStG', '800,00', 'eintragen', expect.any(String)]);
    expect(a.tabellen[1]?.hinweis).toMatch(/keine steuerliche Beratung/);
  });

  it('liefert das PDF und speichert es auf Wunsch im Exportordner', async () => {
    const pdf = await app.inject({ method: 'GET', url: '/api/exporte/elster/kst/2025' });
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toBe('attachment; filename="elster-kst-2025.pdf"');
    const res = await app.inject({ method: 'POST', url: '/api/exporte/elster/ust/2025' });
    expect(res.json()).toEqual({ dateien: ['elster-ust-2025.pdf'] });
    expect(existsSync(join(ordner, 'exports', 'elster-ust-2025.pdf'))).toBe(true);
  });

  it('lehnt unbekannte Art ab', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/elster/est/2025' })).statusCode).toBe(400);
  });
});
