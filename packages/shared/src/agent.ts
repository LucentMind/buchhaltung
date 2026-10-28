import type { ZeileEingabe } from './schemas';

export const MODELLE = ['claude-opus-5-5', 'claude-sonnet-5-5'] as const;
export type Modell = (typeof MODELLE)[number];
export const STANDARD_MODELL: Modell = 'claude-opus-5-5';
export const STANDARD_BUDGET_USD = 5;
/** Abstand der `ping`-Ereignisse im Agent-Stream; bleiben sie aus, baut der Client die Verbindung neu auf. */
export const AGENT_HERZSCHLAG_MS = 15_000;

export type Stufe = 'normal' | 'buchung' | 'kritisch';

/** Vorschau einer Buchung für die Freigabekarte: Zeilen mit Kontonamen, Summen und Belegnummer. */
export interface BuchungVorschau {
  datum: string;
  belegnummer: string;
  text: string;
  zeilen: (ZeileEingabe & { kontoName: string })[];
  sollCent: number;
  habenCent: number;
}

export interface FreigabeAnfrage {
  anfrageId: string;
  toolUseId: string;
  /** Kurzname des Tools, z. B. `buchung_erstellen`. */
  tool: string;
  stufe: Stufe;
  eingabe: Record<string, unknown>;
  vorschau: BuchungVorschau | null;
}

export interface RueckfrageOption { label: string; description: string }
export interface RueckfrageFrage { question: string; header: string; options: RueckfrageOption[]; multiSelect: boolean }
export interface Rueckfrage { anfrageId: string; toolUseId: string; fragen: RueckfrageFrage[] }

export type FreigabeAntwort =
  | { entscheidung: 'freigeben'; eingabe?: Record<string, unknown> }
  | { entscheidung: 'ablehnen'; kommentar?: string }
  | { entscheidung: 'antworten'; antworten: Record<string, string> };

export type FreigabeErgebnis = 'freigegeben' | 'bearbeitet' | 'abgelehnt' | 'verfallen' | 'beantwortet';
export type SitzungStatus = 'bereit' | 'denkt' | 'werkzeug' | 'wartet_auf_freigabe' | 'unterbrochen' | 'fehler';
export type Anmeldequelle = 'unbekannt' | 'claude_login' | 'api_key' | 'auth_token' | 'fehlt';
/** Code des fehler-Ereignisses, wenn das SDK die Anmeldung ablehnt; Server und Oberfläche setzen dann die Anmeldequelle auf 'fehlt'. */
export const FEHLER_ANMELDUNG_FEHLT = 'ANMELDUNG_FEHLT';

export interface Tokens { eingabe: number; ausgabe: number; cacheLesen: number; cacheSchreiben: number }

export type Ereignis =
  | { art: 'status'; status: SitzungStatus; text?: string }
  | { art: 'init'; sdkSessionId: string; anmeldequelle: Anmeldequelle; modell: string }
  | { art: 'text_delta'; nachrichtId: string; text: string }
  | { art: 'nachricht'; nachrichtId: string; text: string }
  | { art: 'werkzeug_start'; toolUseId: string; tool: string; eingabe: Record<string, unknown> }
  | { art: 'werkzeug_ende'; toolUseId: string; ok: boolean; ergebnisKurz: string; dauerMs: number }
  | ({ art: 'freigabe_anfrage' } & FreigabeAnfrage)
  | { art: 'freigabe_erledigt'; anfrageId: string; ergebnis: FreigabeErgebnis; eingabe?: Record<string, unknown> }
  | ({ art: 'rueckfrage' } & Rueckfrage)
  | { art: 'runde_ende'; kostenUsd: number; kostenGesamtUsd: number; tokens: Tokens; dauerMs: number; subtype: string }
  | { art: 'fehler'; code: string; text: string };

export type NummeriertesEreignis = Ereignis & { nr: number; unterhaltungId: number; zeitpunkt: string };

export interface Seitenkontext {
  jahr: number;
  seite: string;
  auswahl?: { buchungId?: number; konto?: string };
}

export interface AgentUnterhaltung {
  id: number;
  titel: string;
  sdkSessionId: string | null;
  modell: Modell;
  anmeldequelle: Anmeldequelle;
  kostenUsd: number;
  budgetUsd: number;
  erstelltAm: string;
  geaendertAm: string;
}

export type AgentNachrichtArt = 'nutzer' | 'assistent' | 'werkzeug' | 'freigabe' | 'rueckfrage' | 'runde' | 'fehler';
export interface AgentNachricht {
  id: number;
  unterhaltungId: number;
  folge: number;
  art: AgentNachrichtArt;
  inhalt: unknown;
  referenz: string | null;
  zeitpunkt: string;
}

export interface AgentAnhang {
  id: number;
  unterhaltungId: number;
  dateiname: string;
  mime: 'application/pdf' | 'image/png' | 'image/jpeg';
  groesseBytes: number;
  belegSha256: string | null;
  erstelltAm: string;
}

export interface AgentStatus {
  anmeldequelle: Anmeldequelle;
  sdkVersion: string | null;
  standardModell: Modell;
  budgetUsd: number;
  laufendeSitzungen: number;
}
