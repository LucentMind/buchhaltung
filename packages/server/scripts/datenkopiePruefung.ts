import { resolve } from 'node:path';

/** Wahr, wenn beide Pfade auf denselben Ordner zeigen (unter Windows ohne Beachtung der Groß-/Kleinschreibung). */
export function istGleicherOrdner(a: string, b: string, plattform: NodeJS.Platform = process.platform): boolean {
  const norm = (p: string) => (plattform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
  return norm(a) === norm(b);
}
