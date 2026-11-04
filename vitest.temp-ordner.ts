import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Jeder Testlauf bekommt einen eigenen Temp-Ordner. Viele Tests legen mit mkdtemp einen Ordner an und räumen ihn
 * nicht weg, das waren über 10.000 Ordner in %TEMP%. os.tmpdir() liest diese Variablen bei jedem Aufruf und die
 * Worker erben sie, also landet alles hier und verschwindet gemeinsam, sobald die Worker beendet sind.
 */
export default function setup(): () => void {
  const ordner = mkdtempSync(join(tmpdir(), 'buchhaltung-test-'));
  for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = ordner;
  return () => {
    try {
      rmSync(ordner, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch (fehler) {
      // Ein übrig gebliebener Ordner ist kein Grund, einen grünen Lauf scheitern zu lassen.
      console.warn(`Temp-Ordner ${ordner} nicht entfernt: ${String(fehler)}`);
    }
  };
}
