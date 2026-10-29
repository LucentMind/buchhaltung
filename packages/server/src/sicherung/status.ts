import { SICHERUNG_ANLAESSE, SicherungBefundSchema } from '@buchhaltung/shared';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { stempel } from './namen';

/** Gerätebezogener Stand der Datensicherung; liegt im Datenordner, gehört nicht ins Archiv. */
export const STATUS_DATEI = 'sicherung.json';

const StatusDateiSchema = z.object({
  version: z.literal(1),
  zielordner: z.string().nullable(),
  letzteAenderung: z.string().nullable(),
  letzteSicherung: z.object({ zeitpunkt: z.string(), datei: z.string(), anlass: z.enum(SICHERUNG_ANLAESSE), befunde: z.array(SicherungBefundSchema) }).nullable(),
  letzterFehler: z.object({ zeitpunkt: z.string(), anlass: z.enum(SICHERUNG_ANLAESSE), nachricht: z.string() }).nullable(),
  wiederherstellungen: z.array(z.object({ zeitpunkt: z.string(), quelle: z.string(), quelleErstellt: z.string(), sicherheitssicherung: z.string() })),
});
export type StatusDatei = z.infer<typeof StatusDateiSchema>;

export const leererStatus = (): StatusDatei => ({ version: 1, zielordner: null, letzteAenderung: null, letzteSicherung: null, letzterFehler: null, wiederherstellungen: [] });

/** Liest sicherung.json; fehlt sie, gilt der leere Stand. Eine ungültige Datei wird als `.defekt-<stempel>` beiseitegelegt. */
export function leseStatusDatei(datenOrdner: string, jetztMs: number): StatusDatei {
  const pfad = join(datenOrdner, STATUS_DATEI);
  if (!existsSync(pfad)) return leererStatus();
  try {
    return StatusDateiSchema.parse(JSON.parse(readFileSync(pfad, 'utf8')));
  } catch {
    renameSync(pfad, `${pfad}.defekt-${stempel(jetztMs)}`);
    return leererStatus();
  }
}

/** Schreibt atomar: erst Temp-Datei, dann umbenennen. */
export function schreibeStatusDatei(datenOrdner: string, status: StatusDatei): void {
  const pfad = join(datenOrdner, STATUS_DATEI);
  const temp = `${pfad}.tmp-${process.pid}`;
  writeFileSync(temp, JSON.stringify(status, null, 2), 'utf8');
  renameSync(temp, pfad);
}
