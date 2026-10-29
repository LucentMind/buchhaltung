import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/connect';
import { Belege, erkenneMime } from '../src/dienste/belege';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { pruefungen } from '../src/dienste/pruefungen';
import { testDb } from './helfer';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

let app: FastifyInstance;
let db: Db;
let ordner: string;

function multipart(dateiname: string, inhalt: Buffer, mime = 'application/octet-stream') {
  const grenze = '----belegtest';
  const kopf = `--${grenze}\r\nContent-Disposition: form-data; name="datei"; filename="${dateiname}"\r\nContent-Type: ${mime}\r\n\r\n`;
  return {
    payload: Buffer.concat([Buffer.from(kopf), inhalt, Buffer.from(`\r\n--${grenze}--\r\n`)]),
    headers: { 'content-type': `multipart/form-data; boundary=${grenze}` },
  };
}

async function buche(datum = '2025-03-01', bruttoCent = 20_000) {
  const res = await app.inject({
    method: 'POST', url: '/api/buchungen',
    payload: { art: 'einfach', vorlageId: null, datum, text: 'Beratung', richtung: 'ausgabe', bruttoCent, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'KEIN' },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: number };
}

async function haengeAn(id: number, name: string, inhalt: Buffer) {
  return app.inject({ method: 'POST', url: `/api/buchungen/${id}/belege`, ...multipart(name, inhalt) });
}

beforeEach(async () => {
  db = testDb();
  ordner = mkdtempSync(join(tmpdir(), 'belege-'));
  app = buildApp({ db, datenOrdner: ordner, jetzt: () => Date.UTC(2026, 0, 15) });
  await app.ready();
});
afterEach(async () => {
  await app.close();
  rmSync(ordner, { recursive: true, force: true });
});

describe('Belege', () => {
  it('erkennt PDF, PNG und JPEG an der Signatur', () => {
    expect(erkenneMime(PDF)).toBe('application/pdf');
    expect(erkenneMime(PNG)).toBe('image/png');
    expect(erkenneMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('image/jpeg');
    expect(erkenneMime(Buffer.from('hallo'))).toBeNull();
  });

  it('hängt einen Beleg an, legt die Datei einmal ab und liefert ihn aus', async () => {
    const b = await buche();
    const res = await haengeAn(b.id, 'rechnung.pdf', PDF);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual([{ sha256: sha(PDF), dateiname: 'rechnung.pdf', mime: 'application/pdf', groesseBytes: PDF.length }]);
    expect(readdirSync(join(ordner, 'belege'))).toEqual([`${sha(PDF)}.pdf`]);

    const liste = (await app.inject({ method: 'GET', url: '/api/buchungen?jahr=2025' })).json();
    expect(liste[0].belege).toHaveLength(1);

    const datei = await app.inject({ method: 'GET', url: `/api/belege/${sha(PDF)}` });
    expect(datei.statusCode).toBe(200);
    expect(datei.headers['content-type']).toBe('application/pdf');
    expect(datei.headers['content-disposition']).toMatch(/^inline/);
    expect(datei.rawPayload.equals(PDF)).toBe(true);
  });

  it('teilt eine Datei zwischen Buchungen und löscht sie erst mit der letzten Referenz', async () => {
    const a = await buche('2025-03-01');
    const c = await buche('2025-03-02');
    await haengeAn(a.id, 'r.pdf', PDF);
    await haengeAn(c.id, 'r.pdf', PDF);
    expect((await haengeAn(a.id, 'r.pdf', PDF)).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: `/api/buchungen/${a.id}/belege/${sha(PDF)}` })).json()).toEqual([]);
    expect(existsSync(join(ordner, 'belege', `${sha(PDF)}.pdf`))).toBe(true);
    expect((await app.inject({ method: 'DELETE', url: `/api/buchungen/${c.id}` })).statusCode).toBe(204);
    expect(existsSync(join(ordner, 'belege', `${sha(PDF)}.pdf`))).toBe(false);
  });

  it('lehnt unbekannte Dateitypen ab', async () => {
    const b = await buche();
    const res = await haengeAn(b.id, 'notiz.txt', Buffer.from('hallo'));
    expect(res.statusCode).toBe(400);
    expect(res.json().fehler.code).toBe('BELEG_TYP');
  });

  it('erlaubt Anhängen in gesperrten Jahren mit Protokoll, Entfernen nur nach Entsperren', async () => {
    const b = await buche('2025-03-01');
    db.prepare("UPDATE geschaeftsjahr SET status = 'abgeschlossen' WHERE jahr = 2025").run();
    expect((await haengeAn(b.id, 'spaet.png', PNG)).statusCode).toBe(201);
    const protokoll = (await app.inject({ method: 'GET', url: '/api/protokoll?jahr=2025' })).json();
    expect(protokoll[0]).toMatchObject({ aktion: 'geaendert', buchungId: b.id });
    expect((await app.inject({ method: 'DELETE', url: `/api/buchungen/${b.id}/belege/${sha(PNG)}` })).statusCode).toBe(423);
  });

  it('meldet Buchungen über 150 € ohne Beleg als Hinweis', async () => {
    const ohne = await buche('2025-03-01', 20_000);
    await buche('2025-03-02', 10_000);
    const mit = await buche('2025-03-03', 30_000);
    await haengeAn(mit.id, 'r.pdf', PDF);
    const treffer = pruefungen(db, 2025).filter((p) => p.code === 'BELEG_FEHLT');
    expect(treffer).toHaveLength(1);
    expect(treffer[0]).toMatchObject({ grad: 'hinweis', buchungId: ohne.id });
  });

  it('ignoriert stornierte Originale bei der Belegprüfung', async () => {
    const b = await buche('2025-03-01', 15_000 + 100);
    expect(pruefungen(db, 2025).filter((p) => p.code === 'BELEG_FEHLT')).toHaveLength(1);
    const storno = await app.inject({ method: 'POST', url: `/api/buchungen/${b.id}/storno` });
    expect(storno.statusCode).toBeLessThan(300);
    expect(pruefungen(db, 2025).filter((p) => p.code === 'BELEG_FEHLT')).toHaveLength(0);
  });

  it('liefert E-Rechnungs-XML als Download mit CSP-Sandbox, PDF inline ohne CSP', async () => {
    const b = await buche();
    const xml = Buffer.from('<?xml version="1.0"?>\n<rsm:CrossIndustryInvoice xmlns:rsm="x"><script xmlns="http://www.w3.org/1999/xhtml">alert(1)</script></rsm:CrossIndustryInvoice>');
    expect((await haengeAn(b.id, 'rechnung.xml', xml)).statusCode).toBe(201);
    await haengeAn(b.id, 'rechnung.pdf', PDF);
    const x = await app.inject({ method: 'GET', url: `/api/belege/${sha(xml)}` });
    expect(x.headers['content-type']).toBe('application/xml');
    expect(x.headers['content-disposition']).toMatch(/^attachment; filename\*=UTF-8''rechnung\.xml$/);
    expect(x.headers['content-security-policy']).toBe('sandbox');
    const p = await app.inject({ method: 'GET', url: `/api/belege/${sha(PDF)}` });
    expect(p.headers['content-disposition']).toMatch(/^inline/);
    expect(p.headers['content-security-policy']).toBeUndefined();
    expect(p.headers['x-content-type-options']).toBe('nosniff');
  });

  it('liefert 404 für unbekannte und 400 für ungültige Beleg-Hashes', async () => {
    expect((await app.inject({ method: 'GET', url: `/api/belege/${'a'.repeat(64)}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/belege/xyz' })).statusCode).toBe(400);
  });

  it('lehnt leere Dateien ab', async () => {
    const b = await buche();
    expect((await haengeAn(b.id, 'leer.pdf', Buffer.alloc(0))).statusCode).toBe(400);
  });

  it('entfernt in gesperrten Jahren nach dem Entsperren und protokolliert es', async () => {
    const b = await buche('2025-03-01');
    expect((await haengeAn(b.id, 'spaet.png', PNG)).statusCode).toBe(201);
    db.prepare("UPDATE geschaeftsjahr SET status = 'abgeschlossen' WHERE jahr = 2025").run();
    const entsperrt = await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2025/entsperren', payload: { begruendung: 'Beleg falsch zugeordnet', bestaetigung: 2025 } });
    expect(entsperrt.statusCode).toBe(200);
    const res = await app.inject({ method: 'DELETE', url: `/api/buchungen/${b.id}/belege/${sha(PNG)}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
    const protokoll = (await app.inject({ method: 'GET', url: '/api/protokoll?jahr=2025' })).json() as { buchungId: number | null; begruendung: string | null }[];
    expect(protokoll.filter((p) => p.buchungId === b.id && p.begruendung === 'Beleg entfernt')).toHaveLength(1);
  });

  it('sperrt Belege an Abschlussbuchungen (409), weil der Ablauf sie beim Neuberechnen löscht', async () => {
    const b = await buche('2025-03-01');
    db.prepare("UPDATE buchung SET herkunft = 'abschluss', abschluss_schritt = 'afa' WHERE id = ?").run(b.id);
    const res = await haengeAn(b.id, 'r.pdf', PDF);
    expect(res.statusCode).toBe(409);
    expect(res.json().fehler.code).toBe('ABSCHLUSSBUCHUNG');
    for (const schritt of ['afa', 'ust', 'rueckstellung', 'ergebnis', 'verwendung']) {
      // auch Übernahme-Buchungen migrierter Jahre (herkunft migration) tragen nur den Schritt
      db.prepare("UPDATE buchung SET herkunft = 'migration', abschluss_schritt = ? WHERE id = ?").run(schritt, b.id);
      expect((await haengeAn(b.id, 'r.pdf', PDF)).statusCode, schritt).toBe(409);
    }
    expect(db.prepare('SELECT COUNT(*) AS n FROM beleg').get()).toEqual({ n: 0 });
    expect(existsSync(join(ordner, 'belege'))).toBe(false);
  });

  it('räumt verwaiste Belegdateien nach einem Abschlussschritt auf, der Buchungen ersetzt', async () => {
    const b = await buche('2025-03-01');
    expect((await haengeAn(b.id, 'r.pdf', PDF)).statusCode).toBe(201);
    // Altbestand: Beleg hängt an einer Abschlussbuchung (anhängen ist jetzt gesperrt)
    db.prepare("UPDATE buchung SET herkunft = 'abschluss', abschluss_schritt = 'afa' WHERE id = ?").run(b.id);
    const datei = join(ordner, 'belege', `${sha(PDF)}.pdf`);
    expect(existsSync(datei)).toBe(true);
    const res = await app.inject({ method: 'POST', url: '/api/geschaeftsjahre/2025/abschluss/afa' });
    expect(res.statusCode).toBe(201);
    expect(existsSync(datei)).toBe(false);
  });

  it('wandelt eine UNIQUE-Verletzung beim Einfügen in einen Validierungsfehler um', () => {
    const echt = db;
    const sha1 = sha(PDF);
    // Bei der Vorabprüfung ist der Beleg (noch) nicht sichtbar, beim INSERT aber schon vorhanden (Wettlauf).
    const proxy = new Proxy(echt, {
      get(ziel, prop) {
        if (prop === 'prepare') {
          return (sql: string) => (sql.includes('FROM beleg WHERE buchung_id = ? AND sha256 = ?') ? { get: () => undefined } : ziel.prepare(sql));
        }
        const wert = Reflect.get(ziel, prop, ziel);
        return typeof wert === 'function' ? wert.bind(ziel) : wert;
      },
    });
    const dienst = new Belege(proxy, new Geschaeftsjahre(echt), ordner);
    echt.prepare("INSERT INTO geschaeftsjahr (jahr) VALUES (2025)").run();
    const gj = (echt.prepare('SELECT id FROM geschaeftsjahr WHERE jahr = 2025').get() as { id: number }).id;
    const bid = Number(echt.prepare("INSERT INTO buchung (geschaeftsjahr_id, datum, belegnummer, text, herkunft) VALUES (?, '2025-03-01', 'X-1', 'x', 'manuell')").run(gj).lastInsertRowid);
    echt.prepare('INSERT INTO beleg (buchung_id, sha256, dateiname_original, mime, groesse_bytes) VALUES (?, ?, ?, ?, ?)').run(bid, sha1, 'a.pdf', 'application/pdf', PDF.length);
    expect(() => dienst.anhaengen(bid, 'a.pdf', PDF)).toThrowError(expect.objectContaining({ name: 'ValidierungsFehler', status: 400 }));
  });

  it('behält Dateien aus dem Belegeingang beim Aufräumen und liefert sie aus', async () => {
    const dienst = new Belege(db, new Geschaeftsjahre(db), ordner);
    const { sha256 } = dienst.ablegen(PDF);
    db.prepare(`INSERT INTO beleg_eingang (sha256, dateiname, mime, groesse_bytes, quelle, status) VALUES (?, 'eingang.pdf', 'application/pdf', ?, 'ablage', 'nicht_erkannt')`).run(sha256, PDF.length);
    expect(dienst.verwaisteLoeschen()).toBe(0);
    expect(existsSync(join(ordner, 'belege', `${sha256}.pdf`))).toBe(true);
    const datei = await app.inject({ method: 'GET', url: `/api/belege/${sha256}` });
    expect(datei.statusCode).toBe(200);
    expect(datei.headers['content-disposition']).toContain('eingang.pdf');
    db.prepare('DELETE FROM beleg_eingang').run();
    expect(dienst.verwaisteLoeschen()).toBe(1);
  });

  it('verknüpft eine abgelegte Datei mit Begründung und protokolliert auch im offenen Jahr', async () => {
    const b = await buche();
    const dienst = new Belege(db, new Geschaeftsjahre(db), ordner);
    const { sha256, mime } = dienst.ablegen(PNG);
    const liste = dienst.verknuepfen(b.id, { sha256, mime, groesseBytes: PNG.length, dateiname: 'quittung.png' }, 'Belegeingang');
    expect(liste).toEqual([{ sha256, dateiname: 'quittung.png', mime: 'image/png', groesseBytes: PNG.length }]);
    const p = db.prepare('SELECT begruendung FROM aenderungsprotokoll WHERE buchung_id = ?').all(b.id) as { begruendung: string }[];
    expect(p.map((x) => x.begruendung)).toContain('Belegeingang');
    expect(() => dienst.verknuepfen(b.id, { sha256, mime, groesseBytes: PNG.length, dateiname: 'quittung.png' })).toThrow(/bereits/);
  });

  it('pruefe schreibt nichts und lehnt falsche Typen ab', () => {
    const dienst = new Belege(db, new Geschaeftsjahre(db), ordner);
    expect(dienst.pruefe(PDF)).toEqual({ sha256: sha(PDF), mime: 'application/pdf' });
    expect(existsSync(join(ordner, 'belege'))).toBe(false);
    expect(() => dienst.pruefe(Buffer.from('hallo'))).toThrow(/Nur PDF, PNG, JPEG und E-Rechnungs-XML/);
    expect(() => dienst.pruefe(Buffer.alloc(0))).toThrow(/leer/);
  });
});

describe('erkenneMime XML', () => {
  it('erkennt CII-XML, lehnt beliebiges XML ab', () => {
    const cii = Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"></rsm:CrossIndustryInvoice>');
    expect(erkenneMime(cii)).toBe('application/xml');
    expect(erkenneMime(Buffer.from('<?xml version="1.0"?><html></html>'))).toBeNull();
  });
});
