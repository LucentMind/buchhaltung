import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gespeicherteSdkKosten } from '../src/kosten';

const ID = '92f0b609-aeb5-4661-9fa5-1f236eb6b60e';

function transkript(zeilen: unknown[], id = ID): string {
  const konfig = mkdtempSync(join(tmpdir(), 'sdk-kosten-'));
  mkdirSync(join(konfig, 'projects', 'anderer-ordner'), { recursive: true });
  mkdirSync(join(konfig, 'projects', 'C--daten-agent-arbeitsordner'), { recursive: true });
  writeFileSync(join(konfig, 'projects', 'C--daten-agent-arbeitsordner', `${id}.jsonl`), zeilen.map((z) => (typeof z === 'string' ? z : JSON.stringify(z))).join('\n') + '\n');
  return konfig;
}

describe('gespeicherteSdkKosten', () => {
  it('liefert totalCostUSD des letzten cost-state-Eintrags der Sitzung', () => {
    const konfig = transkript([
      { type: 'user', sessionId: ID, message: { content: 'type "cost-state" im Text' } },
      { type: 'cost-state', sessionId: ID, totalCostUSD: 0.12 },
      { type: 'assistant', sessionId: ID },
      { type: 'cost-state', sessionId: ID, totalCostUSD: 0.2 },
      { type: 'cost-state', sessionId: 'andere-sitzung', totalCostUSD: 9 },
      '{"type":"cost-state","sessionId":"' + ID + '","totalCost',
    ]);
    expect(gespeicherteSdkKosten(ID, konfig)).toBeCloseTo(0.2);
  });

  it('ist 0 ohne cost-state (abgebrochener Prozess), ohne Transkript und bei unzulässiger Sitzungs-ID', () => {
    const konfig = transkript([{ type: 'user', sessionId: ID }, { type: 'assistant', sessionId: ID }]);
    expect(gespeicherteSdkKosten(ID, konfig)).toBe(0);
    expect(gespeicherteSdkKosten('fehlt-1', konfig)).toBe(0);
    expect(gespeicherteSdkKosten('../anderer-ordner/x', konfig)).toBe(0);
    expect(gespeicherteSdkKosten(ID, join(konfig, 'gibt-es-nicht'))).toBe(0);
  });
});
