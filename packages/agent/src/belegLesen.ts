import { query, type HookCallback, type Options, type PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import { FEHLER_ANMELDUNG_FEHLT } from '@buchhaltung/shared';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import type { QueryFn } from './sitzung';

export interface BelegWerte {
  datum: string | null;
  bruttoCent: number | null;
  steuerCent: number | null;
  aussteller: string | null;
  rechnungsnummer: string | null;
  waehrung: string | null;
}
export type BelegLesenErgebnis = { ok: true; werte: BelegWerte; kostenUsd: number } | { ok: false; code: string; nachricht: string; kostenUsd: number };
export interface BelegLesenOptionen { pfad: string; modell: string; maxBudgetUsd: number; queryFn?: QueryFn }

const WerteSchema = z.object({
  datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  bruttoCent: z.number().int().positive().nullable(),
  steuerCent: z.number().int().nonnegative().nullable(),
  aussteller: z.string().max(200).nullable(),
  rechnungsnummer: z.string().max(100).nullable(),
  waehrung: z.string().max(10).nullable(),
});

export const BELEG_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['datum', 'bruttoCent', 'steuerCent', 'aussteller', 'rechnungsnummer', 'waehrung'],
  properties: {
    datum: { type: ['string', 'null'], description: 'Rechnungs- bzw. Belegdatum als JJJJ-MM-TT' },
    bruttoCent: { type: ['integer', 'null'], description: 'Zu zahlender Gesamtbetrag (brutto) in Cent' },
    steuerCent: { type: ['integer', 'null'], description: 'Ausgewiesene Umsatzsteuer in Cent' },
    aussteller: { type: ['string', 'null'], description: 'Name des Ausstellers (Firma)' },
    rechnungsnummer: { type: ['string', 'null'] },
    waehrung: { type: ['string', 'null'], description: 'ISO-Währungscode, etwa EUR' },
  },
} as const;

export const BELEG_PROMPT = [
  'Du liest genau einen Beleg (Rechnung, Quittung) für eine deutsche Buchhaltung.',
  'Lies die Datei mit dem Werkzeug Read und gib nur die Felder zurück: Belegdatum, Gesamtbetrag brutto in Cent, ausgewiesene Steuer in Cent, Aussteller, Rechnungsnummer, Währung.',
  'Unbekannte Felder sind null. Rate nicht. Kein weiterer Text.',
].join('\n');

/** JSON-Objekt aus einem Text (erstes { bis letztes }). */
function jsonAus(text: string | undefined): unknown {
  if (!text) return undefined;
  const start = text.indexOf('{');
  const ende = text.lastIndexOf('}');
  if (start === -1 || ende <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, ende + 1));
  } catch {
    return undefined;
  }
}

/**
 * Ein einzelner query()-Lauf ohne Buchhaltungswerkzeuge: nur Read auf genau `pfad`.
 * cwd ist ein leerer Temp-Ordner, damit die CLI im Arbeitsverzeichnis nichts anderes findet.
 */
export async function liesBeleg(o: BelegLesenOptionen): Promise<BelegLesenErgebnis> {
  // Windows-Pfade unterscheiden keine Groß-/Kleinschreibung; das Modell schreibt etwa c:\ statt C:\.
  const normal = (p: string): string => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
  const ziel = resolve(o.pfad);
  // StructuredOutput ist das Werkzeug, über das die CLI bei outputFormat json_schema das Ergebnis abgibt.
  const darf = (name: string, eingabe: unknown): boolean =>
    name === 'StructuredOutput' ||
    (name === 'Read' && typeof eingabe === 'object' && eingabe !== null && typeof (eingabe as Record<string, unknown>)['file_path'] === 'string' && normal((eingabe as Record<string, string>)['file_path']!) === normal(ziel));
  const hook: HookCallback = async (input) => {
    const i = input as { tool_name?: string; tool_input?: unknown };
    if (darf(i.tool_name ?? '', i.tool_input)) return {};
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'Nur der Beleg darf gelesen werden.' } };
  };
  const canUseTool = async (name: string, eingabe: Record<string, unknown>): Promise<PermissionResult> =>
    darf(name, eingabe) ? { behavior: 'allow', updatedInput: eingabe } : { behavior: 'deny', message: 'Nur der Beleg darf gelesen werden.' };
  const cwd = mkdtempSync(join(tmpdir(), 'beleg-lesen-'));
  const optionen: Options = {
    model: o.modell,
    systemPrompt: BELEG_PROMPT,
    tools: ['Read'],
    allowedTools: [],
    permissionMode: 'default',
    canUseTool,
    hooks: { PreToolUse: [{ hooks: [hook] }] },
    cwd,
    settingSources: [],
    strictMcpConfig: true,
    settings: { disableClaudeAiConnectors: true },
    persistSession: false,
    maxBudgetUsd: o.maxBudgetUsd,
    maxTurns: 4,
    outputFormat: { type: 'json_schema', schema: BELEG_JSON_SCHEMA as unknown as Record<string, unknown> },
    env: process.env,
  };
  let kostenUsd = 0;
  let anmeldungFehlt = false;
  try {
    const q = (o.queryFn ?? query)({ prompt: `Lies den Beleg ${ziel} und gib die Felder zurück.`, options: optionen });
    for await (const m of q) {
      if (m.type === 'assistant' && (m as { error?: string }).error === 'authentication_failed') anmeldungFehlt = true;
      if (m.type !== 'result') continue;
      const r = m as unknown as { subtype: string; is_error?: boolean; total_cost_usd?: number; result?: string; structured_output?: unknown };
      kostenUsd = r.total_cost_usd ?? 0;
      if (anmeldungFehlt) return { ok: false, code: FEHLER_ANMELDUNG_FEHLT, nachricht: 'Anmeldung fehlt oder ist abgelaufen (claude auth login oder ANTHROPIC_API_KEY).', kostenUsd };
      if (r.subtype === 'error_max_budget_usd') return { ok: false, code: 'BUDGET', nachricht: 'Budget je Lauf erreicht', kostenUsd };
      if (r.subtype !== 'success' || r.is_error) return { ok: false, code: 'SDK', nachricht: r.result || `Lauf beendet mit ${r.subtype}`, kostenUsd };
      const werte = WerteSchema.safeParse(r.structured_output ?? jsonAus(r.result));
      if (!werte.success) return { ok: false, code: 'ANTWORT', nachricht: 'Antwort des Modells ist ungültig', kostenUsd };
      return { ok: true, werte: werte.data, kostenUsd };
    }
    return { ok: false, code: 'SDK', nachricht: 'Kein Ergebnis vom SDK', kostenUsd };
  } catch (e) {
    return { ok: false, code: 'SDK', nachricht: e instanceof Error ? e.message : String(e), kostenUsd };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
