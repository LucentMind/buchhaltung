import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Stand von total_cost_usd, mit dem das SDK eine mit resume fortgesetzte Sitzung beginnt.
 *
 * Das SDK übernimmt beim resume den letzten `cost-state`-Eintrag des Transkripts
 * (`<Konfigordner>/projects/<cwd>/<sessionId>.jsonl`), den es nur beim geordneten Beenden schreibt. Wurde der
 * Prozess abgebrochen (Serverneustart, abort), fehlt er oder ist älter; total_cost_usd beginnt dann bei 0 bzw.
 * beim älteren Stand. Vor dem Start lesen, solange der neue Prozess noch nichts angehängt hat. Ohne Datei,
 * Eintrag oder bei Lesefehlern 0.
 */
export function gespeicherteSdkKosten(sdkSessionId: string, konfigOrdner = process.env['CLAUDE_CONFIG_DIR'] || join(homedir(), '.claude')): number {
  if (!/^[\w-]+$/.test(sdkSessionId)) return 0;
  const projekte = join(konfigOrdner, 'projects');
  let ordner: string[];
  try {
    ordner = readdirSync(projekte);
  } catch {
    return 0;
  }
  for (const o of ordner) {
    let text: string;
    try {
      text = readFileSync(join(projekte, o, `${sdkSessionId}.jsonl`), 'utf8');
    } catch {
      continue;
    }
    let stand = 0;
    for (const zeile of text.split('\n')) {
      if (!zeile.includes('"cost-state"')) continue;
      try {
        const e = JSON.parse(zeile) as { type?: unknown; sessionId?: unknown; totalCostUSD?: unknown };
        if (e.type === 'cost-state' && e.sessionId === sdkSessionId && typeof e.totalCostUSD === 'number' && Number.isFinite(e.totalCostUSD)) stand = e.totalCostUSD;
      } catch {
        // Abgeschnittene letzte Zeile eines abgebrochenen Prozesses.
      }
    }
    return stand;
  }
  return 0;
}
