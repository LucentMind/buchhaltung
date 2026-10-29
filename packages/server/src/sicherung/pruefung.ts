import type { BelegMime, SicherungBefund } from '@buchhaltung/shared';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '../db/connect';
import { BELEG_ENDUNG } from '../dienste/belege';

/** `voll`: integrity_check, Fremdschlüssel, Hashes, verwaiste Dateien. `schnell` (Serverstart): quick_check und fehlende Dateien. */
export type PruefArt = 'voll' | 'schnell';

export function pruefeDatenbank(db: Db, art: PruefArt): SicherungBefund[] {
  let meldungen: string[];
  try {
    meldungen = (db.pragma(art === 'voll' ? 'integrity_check' : 'quick_check') as Record<string, unknown>[]).map((z) => String(Object.values(z)[0] ?? ''));
  } catch (e) {
    meldungen = [(e as Error).message];
  }
  if (meldungen.length !== 1 || meldungen[0] !== 'ok') {
    return [{ code: 'DB_INTEGRITAET', schwere: 'fehler', text: `Datenbank beschädigt: ${meldungen.slice(0, 3).join('; ')}` }];
  }
  if (art === 'schnell') return [];
  const fk = db.pragma('foreign_key_check') as { table: string }[];
  if (fk.length === 0) return [];
  return [{ code: 'FREMDSCHLUESSEL', schwere: 'fehler', text: `${fk.length} verwaiste Verweise in ${[...new Set(fk.map((f) => f.table))].join(', ')}` }];
}

const sha256Datei = (pfad: string): string => createHash('sha256').update(readFileSync(pfad)).digest('hex');

export function pruefeBelegdateien(db: Db, belegOrdner: string, art: PruefArt): SicherungBefund[] {
  const befunde: SicherungBefund[] = [];
  const zeilen = db.prepare('SELECT sha256, mime, group_concat(buchung_id) AS ids FROM beleg GROUP BY sha256, mime ORDER BY sha256').all() as { sha256: string; mime: BelegMime; ids: string }[];
  const bekannt = new Set<string>();
  for (const z of zeilen) {
    const datei = `${z.sha256}.${BELEG_ENDUNG[z.mime]}`;
    bekannt.add(datei);
    const buchungIds = z.ids.split(',').map(Number);
    const pfad = join(belegOrdner, datei);
    if (!existsSync(pfad)) {
      befunde.push({ code: 'BELEGDATEI_FEHLT', schwere: 'fehler', text: `Belegdatei ${datei} fehlt (Buchung ${buchungIds.join(', ')})`, sha256: z.sha256, buchungIds });
    } else if (art === 'voll' && sha256Datei(pfad) !== z.sha256) {
      befunde.push({ code: 'BELEGDATEI_HASH', schwere: 'fehler', text: `Belegdatei ${datei} wurde verändert (Buchung ${buchungIds.join(', ')})`, sha256: z.sha256, buchungIds });
    }
  }
  // Wartende Belege im Belegeingang: Datei liegt schon im Belegordner, gehört aber noch zu keiner Buchung.
  // (Ein Schnappschuss mit älterem Schema, etwa vor Migration 0009, hat die Tabelle noch nicht.)
  const hatEingang = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'beleg_eingang'").get() !== undefined;
  for (const e of (hatEingang ? db.prepare('SELECT sha256, mime FROM beleg_eingang').all() : []) as { sha256: string; mime: BelegMime }[]) bekannt.add(`${e.sha256}.${BELEG_ENDUNG[e.mime]}`);
  if (art === 'voll' && existsSync(belegOrdner)) {
    let reste = 0;
    for (const datei of readdirSync(belegOrdner).sort()) {
      if (datei.includes('.tmp-')) reste++;
      else if (/^[0-9a-f]{64}\.(pdf|png|jpg|xml)$/.test(datei) && !bekannt.has(datei)) {
        befunde.push({ code: 'BELEGDATEI_VERWAIST', schwere: 'hinweis', text: `Belegdatei ${datei} gehört zu keiner Buchung`, sha256: datei.slice(0, 64) });
      }
    }
    if (reste > 0) befunde.push({ code: 'TEMP_RESTE', schwere: 'hinweis', text: `${reste} unvollständige Temp-Dateien im Belegordner` });
  }
  return befunde;
}

export const pruefeDaten = (db: Db, belegOrdner: string, art: PruefArt): SicherungBefund[] => [...pruefeDatenbank(db, art), ...pruefeBelegdateien(db, belegOrdner, art)];
