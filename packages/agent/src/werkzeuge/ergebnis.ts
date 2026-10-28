import { istPortFehler } from '../port';

/** Strukturell `CallToolResult` des MCP-SDK; die Index-Signatur verlangt dessen Zod-Typ. */
export interface ToolErgebnis {
  [x: string]: unknown;
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}

export function jsonErgebnis(wert: unknown): ToolErgebnis {
  return { content: [{ type: 'text', text: JSON.stringify(wert ?? null) }] };
}

/** `details` wird nur mitgegeben, wenn vorhanden (JSON.stringify lässt undefined ohnehin weg). */
export function fehlerErgebnis(code: string, nachricht: string, details?: unknown): ToolErgebnis {
  return { content: [{ type: 'text', text: JSON.stringify({ code, nachricht, details }) }], isError: true };
}

/**
 * Führt eine Port-Operation aus und übersetzt Fehler in ein Ergebnis, das das Modell lesen kann.
 * Unerwartete Fehler (INTERN) kommen zusätzlich mit dem Werkzeugnamen ins Server-Log.
 */
export async function ausfuehren(werkzeug: string, fn: () => unknown | Promise<unknown>): Promise<ToolErgebnis> {
  try {
    return jsonErgebnis(await fn());
  } catch (e) {
    if (istPortFehler(e)) return fehlerErgebnis(e.code, e.message, e.details);
    const name = e instanceof Error ? e.name : '';
    if (name === 'ZeilenFehler') return fehlerErgebnis('VALIDIERUNG', (e as Error).message);
    if (name === 'BuchungNichtAusgeglichenFehler') return fehlerErgebnis('NICHT_AUSGEGLICHEN', (e as Error).message);
    console.error(`Assistent: unerwarteter Fehler im Werkzeug ${werkzeug}:`, e);
    return fehlerErgebnis('INTERN', e instanceof Error ? e.message : String(e));
  }
}
