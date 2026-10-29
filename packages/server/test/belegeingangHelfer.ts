import type { BelegLesenErgebnis } from '@buchhaltung/agent';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';
import { Bankimport } from '../src/dienste/bankimport';
import { Belege } from '../src/dienste/belege';
import { Belegeingang, type BelegeingangOptionen, type BelegLeser } from '../src/dienste/belegeingang';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { testDb } from './helfer';

export const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
export const CLAUDE_OK: BelegLesenErgebnis = {
  ok: true,
  werte: { datum: '2025-03-03', bruttoCent: 11_900, steuerCent: 1_900, aussteller: 'Muster Software GmbH', rechnungsnummer: 'R-2025-0042', waehrung: 'EUR' },
  kostenUsd: 0.03,
};

/** Dienste wie in buildApp, mit Temp-Datenordner, fester Uhr (29.10.2026) und Fake-Leser. */
export function aufbauEingang(extra: Partial<BelegeingangOptionen> = {}) {
  const db = testDb();
  const ordner = mkdtempSync(join(tmpdir(), 'eingang-'));
  const uhr = { ms: Date.UTC(2026, 9, 29, 10) };
  const jahre = new Geschaeftsjahre(db, () => uhr.ms);
  const buchungen = new Buchungen(db, jahre);
  const belege = new Belege(db, jahre, ordner);
  const bankimport = new Bankimport(db, buchungen);
  const leser = vi.fn<BelegLeser>(async () => CLAUDE_OK);
  const anmeldung = { fehlt: false };
  const eingang = new Belegeingang({ db, belege, buchungen, jahre, bankimport, leser, jetzt: () => uhr.ms, agentAnmeldungFehlt: () => anmeldung.fehlt, ...extra });
  return { db, ordner, uhr, jahre, buchungen, belege, bankimport, leser, anmeldung, eingang, aufraeumen: () => rmSync(ordner, { recursive: true, force: true }) };
}

/** Einfache Ausgabe über die Bank (1200) auf 4950, Herkunft Bank-Import. */
export function bucheAusgabe(buchungen: Buchungen, datum: string, bruttoCent: number, text: string, notiz?: string) {
  return buchungen.erstellen(
    { art: 'einfach', datum, text, richtung: 'ausgabe', bruttoCent, finanzkonto: '1200', gegenkonto: '4950', steuerschluessel: 'KEIN', vorlageId: null, ...(notiz ? { notiz } : {}) },
    'bankimport',
  );
}
