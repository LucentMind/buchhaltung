import { describe, expect, it } from 'vitest';
import { projektTools } from '../src/werkzeuge/projekte';
import { ALLOWED_TOOLS, erstelleWerkzeugServer } from '../src/werkzeuge/server';
import { LESE_TOOLS, STUFEN } from '../src/werkzeuge/stufen';
import { FakePort } from './fakePort';

interface Tool { name: string; annotations?: { readOnlyHint?: boolean }; handler: (args: any, extra: unknown) => Promise<{ isError?: boolean }> } // eslint-disable-line @typescript-eslint/no-explicit-any
const hole = (tools: Tool[], name: string) => tools.find((t) => t.name === name)!;

describe('Projekt-Werkzeuge', () => {
  it('zwei Lese- und ein Schreibwerkzeug mit Freigabestufe normal', () => {
    const tools = projektTools(new FakePort()) as Tool[];
    expect(tools.map((t) => t.name).sort()).toEqual(['projekt_zuordnen', 'projektauswertung', 'projekte_liste']);
    expect(LESE_TOOLS).toEqual(expect.arrayContaining(['projekte_liste', 'projektauswertung']));
    expect(ALLOWED_TOOLS).toContain('mcp__buchhaltung__projektauswertung');
    expect(ALLOWED_TOOLS).not.toContain('mcp__buchhaltung__projekt_zuordnen');
    expect(STUFEN.projekt_zuordnen).toBe('normal');
    expect(hole(tools, 'projekt_zuordnen').annotations?.readOnlyHint).toBe(false);
    expect(erstelleWerkzeugServer(new FakePort()).tools?.find((t) => t.name === 'projekt_zuordnen')?.permission_policy).toBe('always_ask');
  });

  it('reicht die Eingaben an den Port', async () => {
    const port = new FakePort();
    const tools = projektTools(port) as Tool[];
    await hole(tools, 'projekte_liste').handler({}, {});
    await hole(tools, 'projektauswertung').handler({ jahr: 2026 }, {});
    await hole(tools, 'projektauswertung').handler({ jahr: 2026, modus: 'kumuliert', projektId: 2 }, {});
    await hole(tools, 'projekt_zuordnen').handler({ buchungIds: [5, 6], projektId: null }, {});
    expect(port.aufrufe).toEqual([
      { methode: 'projekte', args: [] },
      { methode: 'projektauswertung', args: [2026, 'jahr', undefined] },
      { methode: 'projektauswertung', args: [2026, 'kumuliert', 2] },
      { methode: 'projektZuordnen', args: [[5, 6], null] },
    ]);
  });
});
