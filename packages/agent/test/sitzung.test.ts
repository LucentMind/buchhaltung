import type { SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { FEHLER_ANMELDUNG_FEHLT, type Ereignis } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { AgentSitzung, type QueryFn, type SitzungOptionen } from '../src/sitzung';
import { LESE_TOOLS } from '../src/werkzeuge/stufen';
import { FakePort } from './fakePort';

interface FakeOptionen {
  /** Nach dem Skript der ersten Nachricht wartet der Stream auf interrupt() und liefert dann diese Nachrichten (wie das SDK nach einem Abbruch). */
  nachInterrupt?: Partial<SDKMessage>[];
  /** interrupt() schlägt fehl. */
  interruptWirft?: boolean;
}

/**
 * Fake-query: liest die Nutzernachrichten aus dem Generator und spielt je Nachricht ein Skript von SDK-Nachrichten ab.
 * Erfasst die übergebenen Optionen, damit Tests die SDK-Konfiguration prüfen können.
 */
function fakeQuery(skript: (user: SDKUserMessage, nr: number) => Partial<SDKMessage>[], fake: FakeOptionen = {}) {
  let interruptKam: () => void = () => undefined;
  const interrupt = new Promise<void>((r) => { interruptKam = r; });
  const erfasst: { options?: Record<string, unknown>; eingaben: SDKUserMessage[]; interrupts: number; modelle: string[] } = { eingaben: [], interrupts: 0, modelle: [] };
  const fn = ((args: { prompt: AsyncIterable<SDKUserMessage>; options?: Record<string, unknown> }) => {
    erfasst.options = args.options;
    async function* lauf(): AsyncGenerator<SDKMessage, void> {
      yield { type: 'system', subtype: 'init', session_id: 'sdk-1', apiKeySource: 'none', model: 'claude-opus-5-5', tools: ['Read', 'AskUserQuestion', 'mcp__buchhaltung__saldenliste'], mcp_servers: [], uuid: 'u0', cwd: '', permissionMode: 'default', slash_commands: [], output_style: '', skills: [], plugins: [], claude_code_version: '2.1.312' } as unknown as SDKMessage;
      let nr = 0;
      for await (const user of args.prompt) {
        erfasst.eingaben.push(user);
        for (const m of skript(user, nr)) yield m as SDKMessage;
        if (nr === 0 && fake.nachInterrupt) {
          await interrupt;
          for (const m of fake.nachInterrupt) yield m as SDKMessage;
        }
        nr++;
      }
    }
    const gen = lauf() as AsyncGenerator<SDKMessage, void> & { interrupt: () => Promise<void>; setModel: (m: string) => Promise<void>; close: () => void };
    gen.interrupt = async () => {
      erfasst.interrupts++;
      if (fake.interruptWirft) throw new Error('interrupt fehlgeschlagen');
      interruptKam();
    };
    gen.setModel = async (m: string) => { erfasst.modelle.push(m); };
    gen.close = () => undefined;
    return gen;
  }) as unknown as QueryFn;
  return { fn, erfasst };
}

const text = (t: string, uuid: string): Partial<SDKMessage> => ({ type: 'assistant', uuid, session_id: 'sdk-1', parent_tool_use_id: null, message: { role: 'assistant', content: [{ type: 'text', text: t }] } } as unknown as Partial<SDKMessage>);
const ergebnis = (kosten: number): Partial<SDKMessage> => ({ type: 'result', subtype: 'success', session_id: 'sdk-1', uuid: 'r', duration_ms: 50, duration_api_ms: 40, is_error: false, num_turns: 1, result: 'ok', total_cost_usd: kosten, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 }, modelUsage: {}, permission_denials: [], stop_reason: 'end_turn' } as unknown as Partial<SDKMessage>);

function optionen(queryFn: QueryFn, extra: Partial<SitzungOptionen> = {}): SitzungOptionen {
  return { unterhaltungId: 1, modell: 'claude-opus-5-5', budgetUsd: 5, arbeitsordner: 'C:/daten/agent/arbeitsordner', sdkSessionId: null, port: new FakePort(), queryFn, ...extra };
}

const fehlerErgebnis = (subtype: string, kosten: number, extra: Record<string, unknown> = {}): Partial<SDKMessage> => ({ ...ergebnis(kosten), subtype, is_error: true, errors: ['Request was aborted.'], ...extra } as unknown as Partial<SDKMessage>);
const strom = (uuid: string, event: Record<string, unknown>): Partial<SDKMessage> => ({ type: 'stream_event', uuid, session_id: 'sdk-1', parent_tool_use_id: null, event } as unknown as Partial<SDKMessage>);
const delta = (uuid: string, index: number, t: string) => strom(uuid, { type: 'content_block_delta', index, delta: { type: 'text_delta', text: t } });
const kontext = { heute: '2026-10-28', kontext: { jahr: 2026, seite: '/' }, jahrStatus: 'offen' as const, anhaenge: [] };

/** Wartet, bis `anzahl` Ereignisse der Art vorliegen; scheitert nach 1 s, statt den Test hängen zu lassen. */
const bis = (ereignisse: Ereignis[], art: Ereignis['art'], anzahl = 1) => new Promise<void>((r, f) => {
  const t = setInterval(() => {
    if (ereignisse.filter((e) => e.art === art).length >= anzahl) { clearInterval(t); clearTimeout(ende); r(); }
  }, 2);
  const ende = setTimeout(() => {
    clearInterval(t);
    f(new Error(`Zeitüberschreitung beim Warten auf ${anzahl}x ${art}; bisher: ${ereignisse.map((e) => e.art).join(', ')}`));
  }, 1000);
});
const stati = (ereignisse: Ereignis[]) => ereignisse.flatMap((e) => (e.art === 'status' ? [e.text === undefined ? e.status : `${e.status}:${e.text}`] : []));

describe('AgentSitzung', () => {
  it('konfiguriert das SDK wie in der Spec und meldet init', async () => {
    const { fn, erfasst } = fakeQuery(() => []);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    const o = erfasst.options!;
    expect(o['tools']).toEqual(['Read', 'AskUserQuestion']);
    expect(o['allowedTools']).toEqual(LESE_TOOLS.map((t) => `mcp__buchhaltung__${t}`));
    expect(o['permissionMode']).toBe('default');
    expect(o['settingSources']).toEqual([]);
    // claude.ai-Connectoren und fremde MCP-Konfigurationen bleiben draußen (Probelauf: WERKZEUGSATZ mit mcp__claude_ai_*).
    expect(o['strictMcpConfig']).toBe(true);
    expect(o['settings']).toEqual({ disableClaudeAiConnectors: true });
    expect(o['includePartialMessages']).toBe(true);
    expect(o['maxBudgetUsd']).toBe(5);
    expect(o['cwd']).toBe('C:/daten/agent/arbeitsordner');
    expect(o['model']).toBe('claude-opus-5-5');
    expect(o['systemPrompt']).toMatch(/Buchhaltungsassistent der Muster GmbH/);
    expect(o['resume']).toBeUndefined();
    expect((o['mcpServers'] as Record<string, { name: string }>)['buchhaltung']?.name).toBe('buchhaltung');
    expect(ereignisse[0]).toEqual({ art: 'init', sdkSessionId: 'sdk-1', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' });
    expect(s.sdkSessionId).toBe('sdk-1');
    s.beenden();
  });

  it('setzt resume, wenn eine SDK-Session bekannt ist', async () => {
    const { fn, erfasst } = fakeQuery(() => []);
    const s = new AgentSitzung(optionen(fn, { sdkSessionId: 'alt-7' }), () => undefined);
    s.start();
    await new Promise((r) => setTimeout(r, 5));
    expect(erfasst.options?.['resume']).toBe('alt-7');
    s.beenden();
  });

  it('übersetzt eine Runde: Kontextzeile, Text, Ergebnis mit Kosten und Status', async () => {
    const { fn, erfasst } = fakeQuery(() => [text('Der Saldo beträgt 1.234,56 €.', 'a1'), ergebnis(0.02)]);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Wie ist der Bankstand?', kontext: { heute: '2026-10-28', kontext: { jahr: 2026, seite: '/' }, jahrStatus: 'offen', anhaenge: [] } });
    await bis(ereignisse, 'runde_ende');
    const user = erfasst.eingaben[0]!;
    expect(user.parent_tool_use_id).toBeNull();
    expect(user.message.content).toBe('[Kontext] Heute 2026-10-28. Geschäftsjahr 2026 (offen). Seite: Dashboard.\n\nWie ist der Bankstand?');
    expect(ereignisse.map((e) => e.art)).toEqual(['init', 'status', 'nachricht', 'runde_ende', 'status']);
    expect(ereignisse[2]).toEqual({ art: 'nachricht', nachrichtId: 'a1', text: 'Der Saldo beträgt 1.234,56 €.' });
    expect(ereignisse[3]).toMatchObject({ art: 'runde_ende', kostenGesamtUsd: 0.02, tokens: { eingabe: 10, ausgabe: 5, cacheLesen: 100, cacheSchreiben: 20 }, subtype: 'success' });
    expect(ereignisse[4]).toEqual({ art: 'status', status: 'bereit' });
    expect(s.status).toBe('bereit');
    s.beenden();
  });

  it('meldet Werkzeugaufrufe mit Dauer und Text-Deltas', async () => {
    const { fn } = fakeQuery(() => [
      { type: 'stream_event', uuid: 'e1', session_id: 'sdk-1', parent_tool_use_id: null, event: { type: 'message_start', message: { id: 'm1' } } } as unknown as Partial<SDKMessage>,
      { type: 'stream_event', uuid: 'e2', session_id: 'sdk-1', parent_tool_use_id: null, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Ich lese ' } } } as unknown as Partial<SDKMessage>,
      { type: 'assistant', uuid: 'a1', session_id: 'sdk-1', parent_tool_use_id: null, message: { role: 'assistant', content: [{ type: 'text', text: 'Ich lese die Saldenliste.' }, { type: 'tool_use', id: 't1', name: 'mcp__buchhaltung__saldenliste', input: { jahr: 2026 } }] } } as unknown as Partial<SDKMessage>,
      { type: 'user', uuid: 'u1', session_id: 'sdk-1', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '[{"konto":"1200"}]', is_error: false }] } } as unknown as Partial<SDKMessage>,
      text('Fertig.', 'a2'),
      ergebnis(0.03),
    ]);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Saldenliste?', kontext: { heute: '2026-10-28', kontext: { jahr: 2026, seite: '/' }, jahrStatus: 'offen', anhaenge: [] } });
    await bis(ereignisse, 'runde_ende');
    const arten = ereignisse.map((e) => e.art);
    expect(arten).toEqual(['init', 'status', 'text_delta', 'nachricht', 'werkzeug_start', 'status', 'werkzeug_ende', 'status', 'nachricht', 'runde_ende', 'status']);
    // Beim ersten Delta ist die assistant-Nachricht noch unbekannt: die uuid des ersten Deltas ist die nachrichtId,
    // die fertige Nachricht übernimmt sie, damit die Oberfläche beide zusammenführen kann.
    expect(ereignisse[2]).toEqual({ art: 'text_delta', nachrichtId: 'e2', text: 'Ich lese ' });
    expect(ereignisse[3]).toEqual({ art: 'nachricht', nachrichtId: 'e2', text: 'Ich lese die Saldenliste.' });
    expect(ereignisse[4]).toEqual({ art: 'werkzeug_start', toolUseId: 't1', tool: 'saldenliste', eingabe: { jahr: 2026 } });
    expect(ereignisse[6]).toMatchObject({ art: 'werkzeug_ende', toolUseId: 't1', ok: true, ergebnisKurz: '[{"konto":"1200"}]' });
    s.beenden();
  });

  it('Freigabe läuft über die Brücke: Status wartet_auf_freigabe, Antwort löst sie', async () => {
    const { fn, erfasst } = fakeQuery(() => []);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    const canUseTool = erfasst.options!['canUseTool'] as (t: string, i: Record<string, unknown>, o: unknown) => Promise<{ behavior: string }>;
    const p = canUseTool('mcp__buchhaltung__konto_anlegen', { eingabe: { nummer: '4964', name: 'x', typ: 'aufwand' } }, { signal: new AbortController().signal, toolUseID: 't9', requestId: 'r9' });
    await bis(ereignisse, 'freigabe_anfrage');
    expect(ereignisse.at(-1)).toEqual({ art: 'status', status: 'wartet_auf_freigabe' });
    const anfrage = ereignisse.find((e) => e.art === 'freigabe_anfrage');
    if (anfrage?.art !== 'freigabe_anfrage') throw new Error();
    expect(s.antworteFreigabe(anfrage.anfrageId, { entscheidung: 'freigeben' })).toBe(true);
    expect((await p).behavior).toBe('allow');
    s.beenden();
  });

  it('PreToolUse-Hook lehnt fremde Tools ab und lässt eigene durch', async () => {
    const { fn, erfasst } = fakeQuery(() => []);
    const s = new AgentSitzung(optionen(fn), () => undefined);
    s.start();
    await new Promise((r) => setTimeout(r, 5));
    const hooks = erfasst.options!['hooks'] as { PreToolUse: { hooks: ((i: unknown) => Promise<{ hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } }>)[] }[] };
    const hook = hooks.PreToolUse[0]!.hooks[0]!;
    const pre = (tool_name: string, tool_input: Record<string, unknown>) => hook({ hook_event_name: 'PreToolUse', tool_name, tool_input, tool_use_id: 'x', session_id: 's', transcript_path: '', cwd: '' });
    expect((await pre('Bash', {})).hookSpecificOutput?.permissionDecision).toBe('deny');
    expect((await pre('mcp__buchhaltung__saldenliste', {})).hookSpecificOutput).toBeUndefined();
    // Erste Linie für Read: der Hook prüft den Pfad, bevor canUseTool (zweite Prüfung) überhaupt gefragt wird.
    expect((await pre('Read', { file_path: 'C:/daten/agent/arbeitsordner/1/beleg.pdf' })).hookSpecificOutput).toBeUndefined();
    const aussen = await pre('Read', { file_path: 'C:/daten/geheim.txt' });
    expect(aussen.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(aussen.hookSpecificOutput?.permissionDecisionReason).toBe('Lesen ist nur im Arbeitsordner der Anwendung erlaubt.');
    expect((await pre('Read', { file_path: 'C:/daten/agent/arbeitsordner/../geheim.txt' })).hookSpecificOutput?.permissionDecision).toBe('deny');
    expect((await pre('Read', {})).hookSpecificOutput?.permissionDecision).toBe('deny');
    expect((await pre('Read', { file_path: 42 })).hookSpecificOutput?.permissionDecision).toBe('deny');
    s.beenden();
  });

  it('unerwartete Tools im init führen zu fehler und Ende', async () => {
    const { fn } = fakeQuery(() => []);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn, { erwarteteTools: ['Read'] }), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'fehler');
    expect(ereignisse.at(-1)).toMatchObject({ art: 'fehler', code: 'WERKZEUGSATZ' });
    expect(s.laeuft).toBe(false);
  });

  it('unterbrechen, Modellwechsel, beenden lassen offene Freigaben verfallen', async () => {
    const { fn, erfasst } = fakeQuery(() => []);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    await s.unterbrechen();
    expect(erfasst.interrupts).toBe(1);
    expect(ereignisse.at(-1)).toEqual({ art: 'status', status: 'unterbrochen' });
    await s.setzeModell('claude-sonnet-5-5');
    expect(erfasst.modelle).toEqual(['claude-sonnet-5-5']);
    const canUseTool = erfasst.options!['canUseTool'] as (t: string, i: Record<string, unknown>, o: unknown) => Promise<{ behavior: string }>;
    const p = canUseTool('mcp__buchhaltung__konto_anlegen', { eingabe: {} }, { signal: new AbortController().signal, toolUseID: 't1', requestId: 'r1' });
    await bis(ereignisse, 'freigabe_anfrage');
    s.beenden();
    expect((await p).behavior).toBe('deny');
    expect(ereignisse.filter((e) => e.art === 'freigabe_erledigt').at(-1)).toMatchObject({ ergebnis: 'verfallen' });
    expect(s.laeuft).toBe(false);
  });

  it('Fehler des SDK-Prozesses werden gemeldet, Status fehler', async () => {
    const fn = ((): never => { throw new Error('spawn ENOENT'); }) as unknown as QueryFn;
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'fehler');
    expect(ereignisse.at(-1)).toMatchObject({ art: 'fehler', code: 'SDK', text: 'spawn ENOENT' });
    expect(s.status).toBe('fehler');
  });

  it('Stopp während einer Runde: das result danach zählt Kosten, meldet keinen Fehler, Status bleibt unterbrochen', async () => {
    const { fn, erfasst } = fakeQuery(
      (_u, nr) => (nr === 0 ? [strom('e1', { type: 'message_start', message: { id: 'm1' } }), delta('e2', 0, 'Ich rechne ')] : [fehlerErgebnis('error_during_execution', 0.07)]),
      { nachInterrupt: [fehlerErgebnis('error_during_execution', 0.04, { terminal_reason: 'aborted_streaming' })] },
    );
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Rechne lange', kontext });
    await bis(ereignisse, 'text_delta');
    await s.unterbrechen();
    expect(erfasst.interrupts).toBe(1);
    await bis(ereignisse, 'runde_ende');
    expect(ereignisse.filter((e) => e.art === 'fehler')).toEqual([]);
    expect(ereignisse.find((e) => e.art === 'runde_ende')).toMatchObject({ kostenGesamtUsd: 0.04, subtype: 'error_during_execution' });
    expect(s.status).toBe('unterbrochen');
    expect(stati(ereignisse)).toEqual(['denkt', 'unterbrochen']);
    // Die Markierung gilt nur für eine Runde: ein späterer Fehler wird wieder gemeldet.
    s.sende({ text: 'Weiter', kontext });
    await bis(ereignisse, 'fehler');
    expect(ereignisse.at(-1)).toMatchObject({ art: 'fehler', code: 'ERROR_DURING_EXECUTION' });
    s.beenden();
  });

  it('Stopp ohne laufende Runde markiert das nächste result nicht als Abbruch', async () => {
    const { fn } = fakeQuery(() => [fehlerErgebnis('error_max_budget_usd', 5)]);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    await s.unterbrechen();
    s.sende({ text: 'Teuer', kontext });
    await bis(ereignisse, 'fehler');
    expect(ereignisse.at(-1)).toMatchObject({ art: 'fehler', code: 'ERROR_MAX_BUDGET_USD' });
    s.beenden();
  });

  it('unterbrechen lässt Freigaben verfallen und setzt den Status auch, wenn interrupt() scheitert', async () => {
    const { fn, erfasst } = fakeQuery(() => [], { interruptWirft: true });
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    const canUseTool = erfasst.options!['canUseTool'] as (t: string, i: Record<string, unknown>, o: unknown) => Promise<{ behavior: string }>;
    const p = canUseTool('mcp__buchhaltung__konto_anlegen', { eingabe: {} }, { signal: new AbortController().signal, toolUseID: 't1', requestId: 'r1' });
    await bis(ereignisse, 'freigabe_anfrage');
    await expect(s.unterbrechen()).rejects.toThrow('interrupt fehlgeschlagen');
    expect((await p).behavior).toBe('deny');
    expect(ereignisse.find((e) => e.art === 'freigabe_erledigt')).toMatchObject({ ergebnis: 'verfallen' });
    expect(s.status).toBe('unterbrochen');
    s.beenden();
  });

  it('Ende des Streams ohne beenden() ist ein Fehler', async () => {
    const fn = ((): AsyncGenerator<SDKMessage, void> => (async function* () {
      yield { type: 'system', subtype: 'init', session_id: 'sdk-1', apiKeySource: 'none', model: 'claude-opus-5-5', tools: ['Read'] } as unknown as SDKMessage;
    })()) as unknown as QueryFn;
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'fehler');
    expect(ereignisse.at(-1)).toMatchObject({ art: 'fehler', code: 'SITZUNG_BEENDET' });
    expect(s.status).toBe('fehler');
    expect(s.laeuft).toBe(false);
  });

  it('eingereihte Nachricht: nach dem ersten result bleibt der Status denkt, erst danach bereit', async () => {
    const { fn } = fakeQuery((_u, nr) => [text(`Antwort ${nr}`, `a${nr}`), ergebnis(0.01 * (nr + 1))]);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Erste', kontext });
    s.sende({ text: 'Zweite', kontext });
    await bis(ereignisse, 'runde_ende', 2);
    expect(ereignisse.map((e) => e.art)).toEqual(['init', 'status', 'nachricht', 'runde_ende', 'nachricht', 'runde_ende', 'status']);
    expect(stati(ereignisse)).toEqual(['denkt', 'bereit']);
    s.beenden();
  });

  it('queued_turn_count des SDK hat Vorrang vor der eigenen Zählung', async () => {
    // Zwei Sendungen, das SDK fasst sie zu einer Runde zusammen und meldet keine wartende Sendung mehr.
    const { fn } = fakeQuery((_u, nr) => (nr === 0 ? [{ ...ergebnis(0.01), queued_turn_count: 0 } as Partial<SDKMessage>] : []));
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Erste', kontext });
    s.sende({ text: 'Zweite', kontext });
    await bis(ereignisse, 'runde_ende');
    expect(s.status).toBe('bereit');
    s.beenden();
  });

  it('eine neue Runde ohne sende() setzt den Status auf denkt', async () => {
    const { fn } = fakeQuery((_u, nr) => (nr === 0
      ? [fehlerErgebnis('error_max_turns', 0.01), strom('e1', { type: 'message_start', message: { id: 'm2' } }), delta('e2', 0, 'Weiter'), text('Weiter.', 'a2'), ergebnis(0.02)]
      : []));
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Los', kontext });
    await bis(ereignisse, 'runde_ende', 2);
    expect(stati(ereignisse)).toEqual(['denkt', 'fehler', 'denkt', 'bereit']);
    s.beenden();
  });

  it('Verdichten zeigt einen Statustext, status null nimmt ihn wieder weg', async () => {
    const sys = (status: string | null): Partial<SDKMessage> => ({ type: 'system', subtype: 'status', status, uuid: 's', session_id: 'sdk-1' } as unknown as Partial<SDKMessage>);
    const { fn } = fakeQuery(() => [sys('compacting'), sys('compacting'), sys(null), text('Fertig.', 'a1'), ergebnis(0.01)]);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Lang', kontext });
    await bis(ereignisse, 'runde_ende');
    expect(stati(ereignisse)).toEqual(['denkt', 'denkt:Verdichtet den Verlauf', 'denkt', 'bereit']);
    s.beenden();
  });

  it('zwei Textblöcke einer API-Nachricht als getrennte assistant-Frames: je Block eigene nachrichtId', async () => {
    // Echte SDK-Form: ein message_start, je Block Deltas und danach ein assistant-Frame mit nur diesem Block.
    const block = (t: string, uuid: string): Partial<SDKMessage> => ({ type: 'assistant', uuid, session_id: 'sdk-1', parent_tool_use_id: null, message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: t }] } } as unknown as Partial<SDKMessage>);
    const { fn } = fakeQuery(() => [
      strom('e1', { type: 'message_start', message: { id: 'm1' } }),
      strom('e2', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
      delta('e3', 0, 'Erster '),
      delta('e4', 0, 'Teil.'),
      strom('e5', { type: 'content_block_stop', index: 0 }),
      block('Erster Teil.', 'a1'),
      strom('e6', { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }),
      delta('e7', 1, 'Zweiter Teil.'),
      strom('e8', { type: 'content_block_stop', index: 1 }),
      block('Zweiter Teil.', 'a2'),
      strom('e9', { type: 'message_delta', delta: { stop_reason: 'end_turn' } }),
      strom('e10', { type: 'message_stop' }),
      ergebnis(0.01),
    ]);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Zwei Absätze', kontext });
    await bis(ereignisse, 'runde_ende');
    expect(ereignisse.filter((e) => e.art === 'text_delta' || e.art === 'nachricht')).toEqual([
      { art: 'text_delta', nachrichtId: 'e3', text: 'Erster ' },
      { art: 'text_delta', nachrichtId: 'e3', text: 'Teil.' },
      { art: 'nachricht', nachrichtId: 'e3', text: 'Erster Teil.' },
      { art: 'text_delta', nachrichtId: 'e7', text: 'Zweiter Teil.' },
      { art: 'nachricht', nachrichtId: 'e7', text: 'Zweiter Teil.' },
    ]);
    s.beenden();
  });
  it('API-Fehler in der assistant-Nachricht: fehler mit Code und deutschem Text, kein Chattext, kein zweiter Fehler aus dem result', async () => {
    const apiFehler = (art: string, t: string): Partial<SDKMessage> => ({ ...text(t, 'a-err'), error: art } as unknown as Partial<SDKMessage>);
    const istFehler = (r: string): Partial<SDKMessage> => ({ ...ergebnis(0), is_error: true, result: r } as unknown as Partial<SDKMessage>);
    const { fn } = fakeQuery((_u, nr) => (nr === 0
      ? [apiFehler('authentication_failed', 'Invalid API key · Please run /login'), istFehler('Invalid API key · Please run /login')]
      : [apiFehler('rate_limit', 'Rate limit reached'), istFehler('Rate limit reached')]));
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Hallo', kontext });
    await bis(ereignisse, 'runde_ende');
    const fehler = ereignisse.filter((e) => e.art === 'fehler');
    expect(fehler).toHaveLength(1);
    expect(fehler[0]).toMatchObject({ art: 'fehler', code: FEHLER_ANMELDUNG_FEHLT });
    expect((fehler[0] as { text: string }).text).toContain('claude auth login');
    expect(ereignisse.filter((e) => e.art === 'nachricht')).toEqual([]);
    expect(s.status).toBe('fehler');
    expect(stati(ereignisse)).toEqual(['denkt', 'fehler']);
    s.sende({ text: 'Nochmal', kontext });
    await bis(ereignisse, 'runde_ende', 2);
    expect(ereignisse.filter((e) => e.art === 'fehler').at(-1)).toMatchObject({ code: 'RATE_LIMIT' });
    expect((ereignisse.filter((e) => e.art === 'fehler').at(-1) as { text: string }).text).toContain('Sonnet');
    expect(ereignisse.filter((e) => e.art === 'fehler')).toHaveLength(2);
    expect(s.status).toBe('fehler');
    s.beenden();
  });

  it('max_output_tokens ist kein API-Fehler: Text als nachricht (mit Hinweis), kein fehler, Status bereit', async () => {
    const gekuerzt = { ...text('Halbe Antwort', 'a-max'), error: 'max_output_tokens' } as unknown as Partial<SDKMessage>;
    const { fn } = fakeQuery(() => [
      strom('e1', { type: 'message_start', message: { id: 'm1' } }),
      delta('e2', 0, 'Halbe Antwort'),
      gekuerzt,
      ergebnis(0.01),
    ]);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Hallo', kontext });
    await bis(ereignisse, 'runde_ende');
    expect(ereignisse.filter((e) => e.art === 'fehler')).toEqual([]);
    expect(ereignisse.filter((e) => e.art === 'nachricht')).toEqual([
      { art: 'nachricht', nachrichtId: 'e2', text: 'Halbe Antwort (Antwort wegen Längenbegrenzung gekürzt)' },
    ]);
    expect(s.status).toBe('bereit');
    s.beenden();
  });

  it('ein veraltetes apiFehlerGemeldet aus einer Runde ohne result verschluckt den Fehler der nächsten Runde nicht', async () => {
    const apiFehler = { ...text('Rate limit reached', 'a-err'), error: 'rate_limit' } as unknown as Partial<SDKMessage>;
    const { fn } = fakeQuery((_u, nr) => (nr === 0
      ? [apiFehler]
      : [strom('e1', { type: 'message_start', message: { id: 'm2' } }), { ...ergebnis(0), is_error: true, result: 'API Error: 500' } as unknown as Partial<SDKMessage>]));
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Hallo', kontext });
    await bis(ereignisse, 'fehler');
    s.sende({ text: 'Nochmal', kontext });
    await bis(ereignisse, 'runde_ende');
    expect(ereignisse.filter((e) => e.art === 'fehler').at(-1)).toMatchObject({ code: 'API_FEHLER', text: 'API Error: 500' });
    s.beenden();
  });

  it('result mit is_error ist ein Fehler, auch mit subtype success', async () => {
    const { fn } = fakeQuery(() => [{ ...ergebnis(0.01), is_error: true, result: 'API Error: 500 Internal Server Error' } as unknown as Partial<SDKMessage>]);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    s.sende({ text: 'Hallo', kontext });
    await bis(ereignisse, 'fehler');
    expect(ereignisse.at(-1)).toEqual({ art: 'fehler', code: 'API_FEHLER', text: 'API Error: 500 Internal Server Error' });
    expect(s.status).toBe('fehler');
    s.beenden();
  });

  it('Senden während einer offenen Freigabe lässt den Status auf wartet_auf_freigabe', async () => {
    const { fn, erfasst } = fakeQuery(() => []);
    const ereignisse: Ereignis[] = [];
    const s = new AgentSitzung(optionen(fn), (e) => ereignisse.push(e));
    s.start();
    await bis(ereignisse, 'init');
    const canUseTool = erfasst.options!['canUseTool'] as (t: string, i: Record<string, unknown>, o: unknown) => Promise<{ behavior: string }>;
    void canUseTool('mcp__buchhaltung__konto_anlegen', { eingabe: {} }, { signal: new AbortController().signal, toolUseID: 't1', requestId: 'r1' });
    await bis(ereignisse, 'freigabe_anfrage');
    expect(s.status).toBe('wartet_auf_freigabe');
    s.sende({ text: 'Noch eine Frage', kontext });
    expect(s.status).toBe('wartet_auf_freigabe');
    expect(stati(ereignisse)).toEqual(['wartet_auf_freigabe']);
    s.beenden();
  });
});
