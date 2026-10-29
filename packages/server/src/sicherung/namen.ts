import { existsSync } from 'node:fs';
import { join } from 'node:path';

const BERLIN = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** Zeitstempel JJJJ-MM-TTTHHMMSS in Europe/Berlin; sortiert chronologisch. */
export function stempel(ms: number): string {
  const t: Record<string, string> = {};
  for (const p of BERLIN.formatToParts(new Date(ms))) t[p.type] = p.value;
  return `${t['year']}-${t['month']}-${t['day']}T${t['hour']}${t['minute']}${t['second']}`;
}

const ARCHIV_MUSTER = /^buchhaltung-(\d{4})-(\d{2})-(\d{2})T(\d{6})(?:-(\d+))?\.zip$/;

export function archivName(ms: number, nr = 1): string {
  return `buchhaltung-${stempel(ms)}${nr > 1 ? `-${nr}` : ''}.zip`;
}

export interface ArchivName {
  name: string;
  jahr: number;
  monat: number;
  /** Sortierschlüssel: Zeitstempel plus laufende Nummer. */
  schluessel: string;
}

/** Zerlegt einen Archivnamen; andere Dateinamen ergeben null. */
export function leseArchivName(name: string): ArchivName | null {
  const m = ARCHIV_MUSTER.exec(name);
  if (!m) return null;
  const nr = Number(m[5] ?? '1');
  return { name, jahr: Number(m[1]), monat: Number(m[2]), schluessel: `${m[1]}${m[2]}${m[3]}${m[4]}-${String(nr).padStart(4, '0')}` };
}

/** Erster freier Name für diesen Zeitpunkt; zwei Läufe in derselben Sekunde bekommen -2, -3 … */
export function freierArchivName(ordner: string, ms: number): string {
  for (let nr = 1; ; nr++) {
    const name = archivName(ms, nr);
    if (!existsSync(join(ordner, name)) && !existsSync(join(ordner, `.${name}.tmp`))) return name;
  }
}
