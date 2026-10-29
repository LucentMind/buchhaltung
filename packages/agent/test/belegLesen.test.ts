import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import { liesBeleg } from '../src/belegLesen';
import type { QueryFn } from '../src/sitzung';

const PFAD = 'C:/daten/belege/abc.pdf';

/** Fake-query: liefert die Nachrichten des Skripts und merkt sich die Optionen. */
function fake(nachrichten: Partial<SDKMessage>[], merke: { optionen?: Options } = {}): QueryFn {
  return ((arg: { prompt: string; options: Options }) => {
    merke.optionen = arg.options;
    return (async function* () {
      for (const n of nachrichten) yield n as SDKMessage;
    })();
  }) as unknown as QueryFn;
}
const ergebnis = (extra: Record<string, unknown>) => ({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.031, result: '', ...extra }) as unknown as Partial<SDKMessage>;
const werte = { datum: '2025-03-03', bruttoCent: 11_900, steuerCent: 1_900, aussteller: 'Muster Software GmbH', rechnungsnummer: 'R-2025-0042', waehrung: 'EUR' };

describe('liesBeleg', () => {
  it('liefert die strukturierte Ausgabe und die Kosten', async () => {
    const merke: { optionen?: Options } = {};
    const r = await liesBeleg({ pfad: PFAD, modell: 'claude-sonnet-5-5', maxBudgetUsd: 0.25, queryFn: fake([ergebnis({ structured_output: werte })], merke) });
    expect(r).toEqual({ ok: true, werte, kostenUsd: 0.031 });
    expect(merke.optionen).toMatchObject({ model: 'claude-sonnet-5-5', tools: ['Read'], allowedTools: [], settingSources: [], strictMcpConfig: true, persistSession: false, maxBudgetUsd: 0.25, outputFormat: { type: 'json_schema' } });
    expect(merke.optionen?.cwd).not.toContain('belege');
  });

  it('liest JSON aus dem Ergebnistext, wenn keine strukturierte Ausgabe kommt', async () => {
    const r = await liesBeleg({ pfad: PFAD, modell: 'm', maxBudgetUsd: 0.25, queryFn: fake([ergebnis({ result: `Hier: ${JSON.stringify(werte)}` })]) });
    expect(r.ok).toBe(true);
  });

  it('ungültige Antwort ist ein Fehler mit Kosten', async () => {
    const r = await liesBeleg({ pfad: PFAD, modell: 'm', maxBudgetUsd: 0.25, queryFn: fake([ergebnis({ structured_output: { datum: 'gestern' } })]) });
    expect(r).toMatchObject({ ok: false, code: 'ANTWORT', kostenUsd: 0.031 });
  });

  it('Budget und fehlende Anmeldung', async () => {
    const budget = await liesBeleg({ pfad: PFAD, modell: 'm', maxBudgetUsd: 0.25, queryFn: fake([ergebnis({ subtype: 'error_max_budget_usd', is_error: true, total_cost_usd: 0.25 })]) });
    expect(budget).toMatchObject({ ok: false, code: 'BUDGET', kostenUsd: 0.25 });
    const anmeldung = await liesBeleg({ pfad: PFAD, modell: 'm', maxBudgetUsd: 0.25, queryFn: fake([{ type: 'assistant', error: 'authentication_failed', message: { content: [] } } as unknown as Partial<SDKMessage>, ergebnis({ is_error: true, total_cost_usd: 0 })]) });
    expect(anmeldung).toMatchObject({ ok: false, code: 'ANMELDUNG_FEHLT' });
  });

  it('Ausnahme des SDK wird zum Fehler SDK', async () => {
    const fn = ((): never => { throw new Error('spawn ENOENT'); }) as unknown as QueryFn;
    expect(await liesBeleg({ pfad: PFAD, modell: 'm', maxBudgetUsd: 0.25, queryFn: fn })).toEqual({ ok: false, code: 'SDK', nachricht: 'spawn ENOENT', kostenUsd: 0 });
  });

  it('canUseTool erlaubt nur Read genau dieser Datei', async () => {
    const merke: { optionen?: Options } = {};
    await liesBeleg({ pfad: PFAD, modell: 'm', maxBudgetUsd: 0.25, queryFn: fake([ergebnis({ structured_output: werte })], merke) });
    const pruefe = merke.optionen!.canUseTool as unknown as (t: string, i: Record<string, unknown>, o: unknown) => Promise<{ behavior: string }>;
    const opt = { signal: new AbortController().signal, toolUseID: 't' };
    expect((await pruefe('Read', { file_path: PFAD }, opt)).behavior).toBe('allow');
    expect((await pruefe('Read', { file_path: 'C:/daten/belege/anderer.pdf' }, opt)).behavior).toBe('deny');
    expect((await pruefe('Bash', { command: 'dir' }, opt)).behavior).toBe('deny');
  });

  it('erlaubt das Werkzeug StructuredOutput, über das das SDK das Ergebnis abgibt', async () => {
    const merke: { optionen?: Options } = {};
    await liesBeleg({ pfad: PFAD, modell: 'm', maxBudgetUsd: 0.25, queryFn: fake([ergebnis({ structured_output: werte })], merke) });
    const pruefe = merke.optionen!.canUseTool as unknown as (t: string, i: Record<string, unknown>, o: unknown) => Promise<{ behavior: string }>;
    expect((await pruefe('StructuredOutput', werte, { signal: new AbortController().signal, toolUseID: 't' })).behavior).toBe('allow');
    const hook = merke.optionen!.hooks!.PreToolUse![0]!.hooks[0]!;
    const ruf = (tool_name: string, tool_input: unknown) => hook({ hook_event_name: 'PreToolUse', tool_name, tool_input } as never, 't', { signal: new AbortController().signal });
    expect(await ruf('StructuredOutput', werte)).toEqual({});
    expect(await ruf('Read', { file_path: PFAD })).toEqual({});
    expect(await ruf('Bash', { command: 'dir' })).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
  });

  it.runIf(process.platform === 'win32')('Pfadvergleich unter Windows ohne Groß-/Kleinschreibung', async () => {
    const merke: { optionen?: Options } = {};
    await liesBeleg({ pfad: PFAD, modell: 'm', maxBudgetUsd: 0.25, queryFn: fake([ergebnis({ structured_output: werte })], merke) });
    const pruefe = merke.optionen!.canUseTool as unknown as (t: string, i: Record<string, unknown>, o: unknown) => Promise<{ behavior: string }>;
    expect((await pruefe('Read', { file_path: 'c:\\Daten\\Belege\\ABC.pdf' }, { signal: new AbortController().signal, toolUseID: 't' })).behavior).toBe('allow');
  });
});
