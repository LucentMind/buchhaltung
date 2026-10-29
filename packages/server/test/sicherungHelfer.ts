import type { FastifyInstance } from 'fastify';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'vitest';
import { buildApp } from '../src/app';
import { migrate, openDb, type Db } from '../src/db/connect';
import { DB_DATEI } from '../src/db/datei';
import { seed } from '../src/db/seed';
import type { Datensicherung } from '../src/sicherung/dienst';
import { setzeMusterStammdaten } from './helfer';

export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
export const PDF2 = Buffer.from('%PDF-1.4\n2 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
/** 28.10.2026, 18:03:11 Uhr in Berlin. */
export const START = Date.UTC(2026, 9, 28, 17, 3, 11);

export interface Umgebung {
  wurzel: string;
  datenOrdner: string;
  zielOrdner: string;
  dbPfad: string;
  db: Db;
  app: FastifyInstance;
  /** Verstellbare Uhr der Anwendung. */
  uhr: { ms: number };
  aufraeumen: () => Promise<void>;
}

/** Datenordner mit echter DB-Datei (Muster GmbH), leerem Zielordner und laufender App in einem Temp-Ordner. */
export async function umgebung(): Promise<Umgebung> {
  const wurzel = mkdtempSync(join(tmpdir(), 'sicherung-'));
  const datenOrdner = join(wurzel, 'daten');
  const zielOrdner = join(wurzel, 'ziel');
  for (const unter of ['belege', 'exports', join('agent', 'arbeitsordner')]) mkdirSync(join(datenOrdner, unter), { recursive: true });
  mkdirSync(zielOrdner);
  const dbPfad = join(datenOrdner, DB_DATEI);
  const db = openDb(dbPfad);
  migrate(db);
  seed(db);
  setzeMusterStammdaten(db);
  const uhr = { ms: START };
  const app = buildApp({ db, datenOrdner, dbPfad, jetzt: () => uhr.ms });
  await app.ready();
  return {
    wurzel, datenOrdner, zielOrdner, dbPfad, db, app, uhr,
    aufraeumen: async () => {
      await app.close();
      db.close();
      rmSync(wurzel, { recursive: true, force: true });
    },
  };
}

export function multipart(dateiname: string, inhalt: Buffer) {
  const grenze = '----sicherungstest';
  const kopf = `--${grenze}\r\nContent-Disposition: form-data; name="datei"; filename="${dateiname}"\r\nContent-Type: application/octet-stream\r\n\r\n`;
  return {
    payload: Buffer.concat([Buffer.from(kopf), inhalt, Buffer.from(`\r\n--${grenze}--\r\n`)]),
    headers: { 'content-type': `multipart/form-data; boundary=${grenze}` },
  };
}

export async function buche(app: FastifyInstance, datum = '2026-03-01'): Promise<number> {
  const res = await app.inject({
    method: 'POST', url: '/api/buchungen',
    payload: { art: 'einfach', vorlageId: null, datum, text: 'Beratung', richtung: 'ausgabe', bruttoCent: 20_000, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'KEIN' },
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { id: number }).id;
}

export async function haengeAn(app: FastifyInstance, id: number, inhalt: Buffer = PDF): Promise<void> {
  const res = await app.inject({ method: 'POST', url: `/api/buchungen/${id}/belege`, ...multipart('rechnung.pdf', inhalt) });
  expect(res.statusCode).toBe(201);
}

export const anzahlBuchungen = (db: Db): number => (db.prepare('SELECT COUNT(*) AS n FROM buchung').get() as { n: number }).n;

/** Wartet einen Durchgang der Ereignisschleife, damit onResponse-Hooks nach `inject` gelaufen sind. */
export const nachHooks = (): Promise<void> => new Promise((r) => setImmediate(r));

/** Der Dienst der App; in der Testumgebung immer vorhanden, weil ein Datenordner gesetzt ist. */
export const dienst = (u: Umgebung): Datensicherung => {
  if (!u.app.dienste.sicherung) throw new Error('Datensicherung fehlt');
  return u.app.dienste.sicherung;
};
