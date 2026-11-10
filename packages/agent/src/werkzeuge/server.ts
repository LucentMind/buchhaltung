import { createSdkMcpServer, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import type { BuchhaltungsPort } from '../port';
import { leseTools } from './lesen';
import { projektTools } from './projekte';
import { rechnungsTools } from './rechnungen';
import { schreibTools } from './schreiben';
import { LESE_TOOLS, MCP_SERVER_NAME, SCHREIB_TOOLS, vollerName } from './stufen';

/**
 * Nur die lesenden Tools laufen ohne Rückfrage, einzeln benannt (kein Platzhalter, kein bloßes `Read`):
 * Schreib-Tools und `Read` fallen so zu canUseTool durch. Ein bloßer Name in allowedTools würde canUseTool
 * für das ganze Tool überspringen (SDK-Warnung CLAUDE_SDK_CAN_USE_TOOL_SHADOWED); always_ask der
 * Schreib-Tools bleibt als zweite Sicherung.
 */
export const ALLOWED_TOOLS: readonly string[] = LESE_TOOLS.map(vollerName);

export function erstelleWerkzeugServer(port: BuchhaltungsPort): McpSdkServerConfigWithInstance {
  const server = createSdkMcpServer({
    name: MCP_SERVER_NAME,
    version: '1.0.0',
    alwaysLoad: true,
    tools: [...leseTools(port), ...schreibTools(port), ...rechnungsTools(port), ...projektTools(port)],
  });
  return {
    ...server,
    tools: SCHREIB_TOOLS.map((name) => ({ name, permission_policy: 'always_ask' as const })),
  };
}
