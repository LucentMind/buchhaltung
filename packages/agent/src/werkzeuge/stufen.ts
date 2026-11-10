import type { Stufe } from '@buchhaltung/shared';

export const MCP_SERVER_NAME = 'buchhaltung';
const PRAEFIX = `mcp__${MCP_SERVER_NAME}__`;

export const LESE_TOOLS = [
  'geschaeftsjahre', 'konten_liste', 'saldenliste', 'kontenblatt', 'buchungen_suchen', 'buchung_lesen', 'belegnummer_vorschlag', 'buchung_vorschau',
  'dashboard', 'pruefungen', 'abschluss_status', 'auswertung', 'vorlagen_liste', 'anlagen_liste', 'afa_plan', 'klaerung_liste', 'fristen', 'ustva', 'protokoll',
  'einstellungen_lesen', 'stammdaten_lesen', 'anhaenge_liste',
  'rechnungen_liste', 'rechnung_lesen', 'offene_posten', 'kunden_liste', 'artikel_liste',
  'projekte_liste', 'projektauswertung',
] as const;

export const STUFEN = {
  buchung_erstellen: 'buchung',
  buchung_aendern: 'buchung',
  buchung_stornieren: 'kritisch',
  buchung_loeschen: 'kritisch',
  beleg_anhaengen: 'normal',
  beleg_entfernen: 'kritisch',
  konto_anlegen: 'normal',
  konto_aendern: 'normal',
  vorlage_anlegen: 'normal',
  vorlage_aendern: 'normal',
  vorlage_loeschen: 'kritisch',
  anlage_anlegen: 'normal',
  anlage_aendern: 'normal',
  anlage_loeschen: 'kritisch',
  klaerung_erledigen: 'normal',
  abschluss_schritt_erzeugen: 'normal',
  rueckstellung_setzen: 'normal',
  jahr_abschliessen: 'kritisch',
  frist_erledigt: 'normal',
  einstellungen_schreiben: 'normal',
  stammdaten_schreiben: 'normal',
  rechnung_entwurf_anlegen: 'normal',
  rechnung_entwurf_aendern: 'normal',
  kunde_anlegen: 'normal',
  projekt_zuordnen: 'normal',
} as const satisfies Record<string, Stufe>;

export type SchreibTool = keyof typeof STUFEN;
export const SCHREIB_TOOLS = Object.keys(STUFEN) as SchreibTool[];

/** `mcp__buchhaltung__buchung_erstellen` → `buchung_erstellen`; eingebaute Tools bleiben unverändert. */
export function kurzname(toolName: string): string {
  return toolName.startsWith(PRAEFIX) ? toolName.slice(PRAEFIX.length) : toolName;
}

export function istSchreibTool(toolName: string): toolName is `${typeof PRAEFIX}${SchreibTool}` {
  return toolName.startsWith(PRAEFIX) && Object.hasOwn(STUFEN, kurzname(toolName));
}

export function vollerName(kurz: string): string {
  return `${PRAEFIX}${kurz}`;
}
