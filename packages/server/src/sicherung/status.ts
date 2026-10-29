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

const SPERRCODES = new Set(['EBUSY', 'EACCES', 'EPERM']);
const LESE_PAUSEN_MS = [50, 100, 200];

/** Synchrone Pause; der Status wird beim Start im Konstruktor gelesen. */
const schlafe = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** Liest die Datei; bei einer Sperre (Virenscanner, Synchronisierung) kurz wiederholt. `null`, wenn sie fehlt. */
function leseRoh(pfad: string, lesen: (pfad: string) => string): string | null {
  for (let i = 0; ; i++) {
    try {
      return lesen(pfad);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? '';
      if (code === 'ENOENT') return null;
      const pause = LESE_PAUSEN_MS[i];
      if (pause === undefined || !SPERRCODES.has(code)) {
        throw new Error(`${STATUS_DATEI} kann nicht gelesen werden (${code || 'Fehler'}: ${(e as Error).message}). Die Datei bleibt unverändert; bitte prüfen, ob ein anderes Programm sie sperrt, und den Server neu starten.`, { cause: e });
      }
      schlafe(pause);
    }
  }
}

/**
 * Liest sicherung.json; fehlt sie, gilt der leere Stand. Nur ungültiger Inhalt (kein JSON, falsche Struktur) wird als
 * `.defekt-<stempel>` beiseitegelegt. Lässt sich die Datei nicht lesen, bleibt sie unangetastet und der Fehler wird
 * geworfen: Ein leerer Stand würde sie beim nächsten Schreiben überschreiben (Zielordner, Wiederherstellungen).
 */
export function leseStatusDatei(datenOrdner: string, jetztMs: number, lesen: (pfad: string) => string = (p) => readFileSync(p, 'utf8')): StatusDatei {
  const pfad = join(datenOrdner, STATUS_DATEI);
  if (!existsSync(pfad)) return leererStatus();
  const roh = leseRoh(pfad, lesen);
  if (roh === null) return leererStatus();
  try {
    return StatusDateiSchema.parse(JSON.parse(roh));
  } catch (e) {
    if (!(e instanceof SyntaxError) && !(e instanceof z.ZodError)) throw e;
    try {
      renameSync(pfad, `${pfad}.defekt-${stempel(jetztMs)}`);
    } catch {
      // Nicht beiseitezulegen: leer starten; das nächste Schreiben ersetzt die ungültige Datei.
    }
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
