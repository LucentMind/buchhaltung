import { query, type HookCallback, type HookJSONOutput, type Options, type Query, type SDKAssistantMessageError, type SDKMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { FEHLER_ANMELDUNG_FEHLT, type Anmeldequelle, type Ereignis, type FreigabeAntwort, type SitzungStatus } from '@buchhaltung/shared';
import { pruefeEreignis } from './ereignisse';
import { FreigabeBruecke, pfadImOrdner } from './freigaben';
import type { BuchhaltungsPort } from './port';
import { kontextzeile, systemPrompt, type KontextEingabe } from './prompt';
import { Warteschlange } from './warteschlange';
import { ALLOWED_TOOLS, erstelleWerkzeugServer } from './werkzeuge/server';
import { MCP_SERVER_NAME, kurzname } from './werkzeuge/stufen';

export type QueryFn = typeof query;

export interface SitzungNachricht {
  text: string;
  kontext: KontextEingabe;
}

export interface SitzungOptionen {
  unterhaltungId: number;
  modell: string;
  budgetUsd: number;
  /** Absoluter Pfad; cwd des SDK und Grenze für Read. */
  arbeitsordner: string;
  sdkSessionId: string | null;
  port: BuchhaltungsPort;
  /** Nur für Tests: Ersatz für query() des SDK. */
  queryFn?: QueryFn;
  /** Eingebaute Tools, die im init erwartet werden; alles andere außer mcp__buchhaltung__* und ToolSearch ist ein Fehler. */
  erwarteteTools?: string[];
}

const EINGEBAUT = ['Read', 'AskUserQuestion'];
const TOLERIERT = new Set(['ToolSearch']);
const ERGEBNIS_KURZ = 500;
const VERDICHTEN = 'Verdichtet den Verlauf';

/** Codes der fehler-Ereignisse, mit denen der SDK-Prozess endet (Exception bzw. Ende des Streams ohne beenden()). */
export const FEHLER_SDK = 'SDK';
export const FEHLER_SITZUNG_BEENDET = 'SITZUNG_BEENDET';

/** Texte zu `SDKAssistantMessage.error`; Code im fehler-Ereignis ist der SDK-Wert in Großbuchstaben, bei authentication_failed FEHLER_ANMELDUNG_FEHLT. */
const API_FEHLER: Record<SDKAssistantMessageError, string> = {
  authentication_failed: 'Anmeldung fehlt oder ist abgelaufen. Im Terminal claude auth login ausführen oder ANTHROPIC_API_KEY setzen und den Server neu starten.',
  oauth_org_not_allowed: 'Die Organisation des Claude-Kontos ist für diesen Zugang nicht freigegeben.',
  account_on_hold: 'Das Claude-Konto ist gesperrt.',
  verification_required: 'Das Claude-Konto muss erst bestätigt werden.',
  billing_error: 'Abrechnungsproblem beim Claude-Konto (Guthaben oder Zahlungsdaten prüfen).',
  rate_limit: 'Nutzungsgrenze erreicht. Später erneut versuchen oder auf Sonnet wechseln.',
  overloaded: 'Der Claude-Dienst ist überlastet. Bitte gleich noch einmal versuchen.',
  invalid_request: 'Die Anfrage an den Claude-Dienst war ungültig.',
  model_not_found: 'Das gewählte Modell ist nicht verfügbar.',
  server_error: 'Serverfehler beim Claude-Dienst. Bitte erneut versuchen.',
  unknown: 'Unbekannter Fehler beim Claude-Dienst.',
  max_output_tokens: 'Die Antwort wurde an der Längengrenze abgeschnitten.',
  cloud_credential_error: 'Zugangsdaten des Cloud-Anbieters fehlen oder sind ungültig.',
};

/** Wird an eine wegen max_output_tokens gekürzte Antwort angehängt. */
const HINWEIS_GEKUERZT = '(Antwort wegen Längenbegrenzung gekürzt)';

/** Felder einer result-Nachricht, die die Sitzung auswertet (SDKResultSuccess | SDKResultError). */
interface ErgebnisNachricht {
  subtype: string;
  total_cost_usd: number;
  duration_ms: number;
  usage: Record<string, number>;
  errors?: string[];
  queued_turn_count?: number;
  /** Auch bei subtype success gesetzt, wenn die Runde an einem API-Fehler endete; `result` trägt dann den Fehlertext. */
  is_error?: boolean;
  result?: string;
}

function ablehnen(grund: string): HookJSONOutput {
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: grund } };
}

/** Werte laut `ApiKeySource` des SDK; 'none' steht für claude.ai-Anmeldung (auch Bearer-Token oder Cloud-Anbieter). */
function anmeldequelle(apiKeySource: unknown): Anmeldequelle {
  switch (apiKeySource) {
    case 'ANTHROPIC_API_KEY':
    case 'apiKeyHelper':
    case '/login managed key':
      return 'api_key';
    case 'ANTHROPIC_AUTH_TOKEN':
      return 'auth_token';
    case 'none':
    case 'claude.ai':
    case 'oauth':
      return 'claude_login';
    default:
      return 'unbekannt';
  }
}

/**
 * Eine Unterhaltung = eine langlebige query() im Streaming-Input-Modus.
 * Übersetzt SDK-Nachrichten in Ereignisse der Anwendung; Freigaben laufen über die FreigabeBruecke.
 */
export class AgentSitzung {
  private readonly eingang = new Warteschlange<SDKUserMessage>();
  private readonly abbruch = new AbortController();
  private readonly bruecke: FreigabeBruecke;
  private q: Query | null = null;
  private _status: SitzungStatus = 'bereit';
  private statusText: string | undefined;
  private _sdkSessionId: string | null;
  private _laeuft = false;
  private aktuelleNachrichtId: string | null = null;
  private readonly werkzeugStart = new Map<string, number>();
  /** Gesendete, noch nicht mit einem result beantwortete Nachrichten (Schätzung, falls das SDK kein queued_turn_count liefert). */
  private offeneRunden = 0;
  /** Gesetzt von unterbrechen() während einer Runde; das nächste result gilt dann als Abbruch, nicht als Fehler. */
  private unterbrechungAusstehend = false;
  /** Ein API-Fehler der assistant-Nachricht wurde schon gemeldet; das result derselben Runde meldet ihn nicht noch einmal. */
  private apiFehlerGemeldet = false;

  constructor(private readonly opt: SitzungOptionen, private readonly meldeRoh: (e: Ereignis) => void) {
    this._sdkSessionId = opt.sdkSessionId;
    this.bruecke = new FreigabeBruecke({
      melde: (e) => {
        this.melde(e);
        if (e.art === 'freigabe_anfrage' || e.art === 'rueckfrage') this.setzeStatus('wartet_auf_freigabe');
        if (e.art === 'freigabe_erledigt' && this._status === 'wartet_auf_freigabe' && this.bruecke.offene().length === 0) this.setzeStatus('denkt');
      },
      port: opt.port,
      arbeitsordner: opt.arbeitsordner,
    });
  }

  get status(): SitzungStatus { return this._status; }
  get sdkSessionId(): string | null { return this._sdkSessionId; }
  get laeuft(): boolean { return this._laeuft; }

  private melde(e: Ereignis): void {
    this.meldeRoh(pruefeEreignis(e));
  }

  private setzeStatus(status: SitzungStatus, text?: string): void {
    if (this._status === status && this.statusText === text) return;
    this._status = status;
    this.statusText = text;
    this.melde(text === undefined ? { art: 'status', status } : { art: 'status', status, text });
  }

  /** Status zuerst, dann das Fehlerereignis: das Fehlerereignis ist das letzte, was die Oberfläche zu dieser Ursache sieht. */
  private fehler(code: string, text: string): void {
    this.setzeStatus('fehler');
    this.melde({ art: 'fehler', code, text });
  }

  /**
   * Erste Linie für Werkzeugsatz und Read-Grenze. Hooks laufen vor allen Erlaubnisregeln. `Read` steht nicht
   * in `allowedTools` und fällt deshalb zu canUseTool durch, das den Pfad ein zweites Mal prüft; ob die CLI
   * Read im cwd vorher selbst erlaubt, hängt nicht von uns ab, darum bleibt die Pfadprüfung hier.
   */
  private whitelistHook: HookCallback = async (input) => {
    const name = (input as { tool_name?: string }).tool_name ?? '';
    if (name === 'Read') {
      const eingabe = (input as { tool_input?: unknown }).tool_input;
      const pfad = eingabe && typeof eingabe === 'object' ? (eingabe as Record<string, unknown>)['file_path'] : undefined;
      if (typeof pfad === 'string' && pfadImOrdner(this.opt.arbeitsordner, pfad)) return {};
      return ablehnen('Lesen ist nur im Arbeitsordner der Anwendung erlaubt.');
    }
    const erlaubt = name.startsWith(`mcp__${MCP_SERVER_NAME}__`) || EINGEBAUT.includes(name) || TOLERIERT.has(name);
    if (erlaubt) return {};
    return ablehnen(`Werkzeug ${name} ist in dieser Anwendung nicht erlaubt.`);
  };

  /** Firmenname für den System-Prompt; ohne Stammdaten (oder wenn der Port sie nicht liefert) bleibt der Prompt allgemein. */
  private firma(): string {
    try {
      return this.opt.port.stammdaten().firma;
    } catch {
      return '';
    }
  }

  private optionen(): Options {
    const o: Options = {
      model: this.opt.modell,
      systemPrompt: systemPrompt(this.firma()),
      tools: [...EINGEBAUT],
      mcpServers: { [MCP_SERVER_NAME]: erstelleWerkzeugServer(this.opt.port) },
      allowedTools: [...ALLOWED_TOOLS],
      permissionMode: 'default',
      canUseTool: this.bruecke.canUseTool,
      hooks: { PreToolUse: [{ hooks: [this.whitelistHook] }] },
      cwd: this.opt.arbeitsordner,
      settingSources: [],
      // Nur der eigene MCP-Server: keine .mcp.json, Plugins oder sonstigen MCP-Konfigurationen (CLI --strict-mcp-config).
      strictMcpConfig: true,
      // Flag-Settings nur für den gestarteten SDK-Prozess: claude.ai-Connectoren des Kontos nicht verbinden,
      // sonst landen sie im Werkzeugsatz und init() beendet die Sitzung (WERKZEUGSATZ).
      settings: { disableClaudeAiConnectors: true },
      includePartialMessages: true,
      maxBudgetUsd: this.opt.budgetUsd,
      abortController: this.abbruch,
      env: process.env,
    };
    if (this._sdkSessionId) o.resume = this._sdkSessionId;
    return o;
  }

  /** Startet den SDK-Prozess im Hintergrund; Fehler werden als Ereignis gemeldet, nicht geworfen. */
  start(): void {
    if (this._laeuft) return;
    this._laeuft = true;
    void this.lauf();
  }

  private async lauf(): Promise<void> {
    try {
      const fn = this.opt.queryFn ?? query;
      this.q = fn({ prompt: this.eingang, options: this.optionen() });
      for await (const m of this.q) this.verarbeite(m);
      // Ende des Streams ohne beenden(): der SDK-Prozess ist von selbst ausgestiegen.
      if (!this.abbruch.signal.aborted) this.fehler(FEHLER_SITZUNG_BEENDET, 'Der Assistent wurde unerwartet beendet. Bitte die Unterhaltung neu starten.');
    } catch (e) {
      if (!this.abbruch.signal.aborted) {
        this.fehler(FEHLER_SDK, e instanceof Error ? e.message : String(e));
      }
    } finally {
      this._laeuft = false;
      this.bruecke.verfallenLassen();
    }
  }

  sende(n: SitzungNachricht): void {
    const inhalt = `${kontextzeile(n.kontext)}\n\n${n.text}`;
    this.eingang.push({ type: 'user', message: { role: 'user', content: inhalt }, parent_tool_use_id: null });
    this.offeneRunden++;
    // Eine offene Freigabe hält die Runde an; die Nachricht wartet in der Warteschlange, der Status bleibt.
    if (this._status !== 'wartet_auf_freigabe') this.setzeStatus('denkt');
  }

  antworteFreigabe(anfrageId: string, antwort: FreigabeAntwort): boolean {
    return this.bruecke.antworte(anfrageId, antwort);
  }

  offeneAnfragen() {
    return this.bruecke.offene();
  }

  /**
   * Bricht die laufende Runde ab. Freigaben verfallen und der Status wechselt sofort, auch wenn interrupt() scheitert;
   * das SDK liefert danach noch ein result der abgebrochenen Runde, das ergebnis() ohne Fehlermeldung verbucht.
   */
  async unterbrechen(): Promise<void> {
    if (this.offeneRunden > 0) this.unterbrechungAusstehend = true;
    this.bruecke.verfallenLassen();
    this.setzeStatus('unterbrochen');
    try {
      await this.q?.interrupt();
    } catch (e) {
      // Die Runde läuft weiter; ihr result ist dann kein Abbruch.
      this.unterbrechungAusstehend = false;
      throw e;
    }
  }

  async setzeModell(modell: string): Promise<void> {
    await this.q?.setModel(modell);
  }

  /** Beendet den Prozess; offene Freigaben verfallen. */
  beenden(): void {
    this.eingang.schliessen();
    this.abbruch.abort();
    this.bruecke.verfallenLassen();
    this._laeuft = false;
  }

  private verarbeite(m: SDKMessage): void {
    switch (m.type) {
      case 'system':
        if (m.subtype === 'init') this.init(m as unknown as { session_id: string; apiKeySource: unknown; model: string; tools: string[] });
        else if (m.subtype === 'status') this.systemStatus((m as { status?: string | null }).status ?? null);
        return;
      case 'stream_event':
        this.streamEvent(m as unknown as { uuid: string; event: { type: string; message?: { id: string }; delta?: { type: string; text?: string } } });
        return;
      case 'assistant':
        this.assistent(m as unknown as { uuid: string; error?: SDKAssistantMessageError; message: { content: { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }[] } });
        return;
      case 'user':
        this.werkzeugErgebnisse(m as unknown as { message: { content: unknown } });
        return;
      case 'result':
        this.ergebnis(m as unknown as ErgebnisNachricht);
        return;
      default:
        return;
    }
  }

  private init(m: { session_id: string; apiKeySource: unknown; model: string; tools: string[] }): void {
    this._sdkSessionId = m.session_id;
    this.melde({ art: 'init', sdkSessionId: m.session_id, anmeldequelle: anmeldequelle(m.apiKeySource), modell: m.model });
    const erwartet = new Set(this.opt.erwarteteTools ?? EINGEBAUT);
    const fremd = m.tools.filter((t) => !t.startsWith(`mcp__${MCP_SERVER_NAME}__`) && !erwartet.has(t) && !TOLERIERT.has(t));
    if (fremd.length > 0) {
      this.fehler('WERKZEUGSATZ', `Unerwartete Werkzeuge im SDK: ${fremd.join(', ')}`);
      this.beenden();
    }
  }

  private systemStatus(status: string | null): void {
    if (status === 'compacting') this.setzeStatus('denkt', VERDICHTEN);
    else if (status === null && this.statusText === VERDICHTEN) this.setzeStatus('denkt');
  }

  /** Eine Runde beginnt auch ohne sende(), etwa eine eingereihte Nachricht nach einem result. */
  private rundeLaeuft(): void {
    if (this.unterbrechungAusstehend) return;
    if (this._status !== 'denkt' && this._status !== 'werkzeug') this.setzeStatus('denkt');
  }

  private streamEvent(m: { uuid: string; event: { type: string; message?: { id: string }; delta?: { type: string; text?: string } } }): void {
    if (m.event.type === 'message_start') {
      this.aktuelleNachrichtId = null;
      // Neue API-Antwort: ein Merker aus einer Runde ohne result darf deren Fehlermeldung nicht verschlucken.
      this.apiFehlerGemeldet = false;
      this.rundeLaeuft();
    }
    if (m.event.type === 'content_block_delta' && m.event.delta?.type === 'text_delta' && m.event.delta.text) {
      this.rundeLaeuft();
      // Die endgültige assistant-Nachricht trägt dieselbe uuid wie ihre Stream-Ereignisse nicht zwingend;
      // wir verwenden die uuid des ersten Deltas als nachrichtId und übernehmen sie in assistent().
      this.aktuelleNachrichtId ??= m.uuid;
      this.melde({ art: 'text_delta', nachrichtId: this.aktuelleNachrichtId, text: m.event.delta.text });
    }
  }

  private assistent(m: { uuid: string; error?: SDKAssistantMessageError; message: { content: { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }[] } }): void {
    const text = m.message.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
    // max_output_tokens ist eine gekürzte, aber echte Antwort; die CLI kann danach weitermachen. Kein API-Fehler.
    const gekuerzt = m.error === 'max_output_tokens';
    if (m.error && !gekuerzt) {
      // Synthetische Fehlernachricht der CLI (etwa „Please run /login“): als Fehler melden, nicht als Antwort im Chat.
      this.aktuelleNachrichtId = null;
      this.apiFehler(m.error, text);
      return;
    }
    if (text.trim()) {
      this.melde({ art: 'nachricht', nachrichtId: this.aktuelleNachrichtId ?? m.uuid, text: gekuerzt ? `${text} ${HINWEIS_GEKUERZT}` : text });
    }
    this.aktuelleNachrichtId = null;
    for (const b of m.message.content) {
      if (b.type === 'tool_use' && b.id && b.name) {
        this.werkzeugStart.set(b.id, Date.now());
        this.melde({ art: 'werkzeug_start', toolUseId: b.id, tool: kurzname(b.name), eingabe: b.input ?? {} });
        this.setzeStatus('werkzeug');
      }
    }
  }

  private apiFehler(art: SDKAssistantMessageError, sdkText: string): void {
    const code = art === 'authentication_failed' ? FEHLER_ANMELDUNG_FEHLT : art.toUpperCase();
    const text = API_FEHLER[art] ?? API_FEHLER.unknown;
    this.apiFehlerGemeldet = true;
    this.fehler(code, sdkText.trim() ? `${text} (SDK: ${sdkText.trim()})` : text);
  }

  private werkzeugErgebnisse(m: { message: { content: unknown } }): void {
    if (!Array.isArray(m.message.content)) return;
    for (const b of m.message.content as { type: string; tool_use_id?: string; content?: unknown; is_error?: boolean }[]) {
      if (b.type !== 'tool_result' || !b.tool_use_id) continue;
      const start = this.werkzeugStart.get(b.tool_use_id);
      this.werkzeugStart.delete(b.tool_use_id);
      const roh = typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? '');
      this.melde({ art: 'werkzeug_ende', toolUseId: b.tool_use_id, ok: !b.is_error, ergebnisKurz: roh.slice(0, ERGEBNIS_KURZ), dauerMs: start ? Date.now() - start : 0 });
      this.setzeStatus('denkt');
    }
  }

  /**
   * Beide Kostenfelder tragen hier total_cost_usd, also den kumulierten Stand dieses query()-Aufrufs (nach resume
   * ab dem cost-state des Transkripts, siehe gespeicherteSdkKosten); die Verwaltung im Server rechnet daraus
   * Rundenkosten (Differenz) und Gesamtkosten der Unterhaltung.
   */
  private ergebnis(m: ErgebnisNachricht): void {
    this.melde({
      art: 'runde_ende',
      kostenUsd: m.total_cost_usd,
      kostenGesamtUsd: m.total_cost_usd,
      tokens: { eingabe: m.usage['input_tokens'] ?? 0, ausgabe: m.usage['output_tokens'] ?? 0, cacheLesen: m.usage['cache_read_input_tokens'] ?? 0, cacheSchreiben: m.usage['cache_creation_input_tokens'] ?? 0 },
      dauerMs: m.duration_ms,
      subtype: m.subtype,
    });
    const schonGemeldet = this.apiFehlerGemeldet;
    this.apiFehlerGemeldet = false;
    // queued_turn_count zählt wartende Sendungen genauer (zusammengefasste Nachrichten); sonst eigene Zählung.
    this.offeneRunden = typeof m.queued_turn_count === 'number' ? m.queued_turn_count : Math.max(0, this.offeneRunden - 1);
    if (this.unterbrechungAusstehend) {
      // Abgebrochene Runde (meist error_during_execution): Kosten zählen, aber kein Fehlerbanner.
      this.unterbrechungAusstehend = false;
      this.setzeStatus('unterbrochen');
    } else if (m.subtype !== 'success' || m.is_error === true) {
      if (schonGemeldet) this.setzeStatus('fehler');
      else if (m.subtype !== 'success') this.fehler(m.subtype.toUpperCase(), m.errors?.join('; ') || `Runde endete mit ${m.subtype}`);
      else this.fehler('API_FEHLER', m.result?.trim() || m.errors?.join('; ') || 'Die Runde endete mit einem API-Fehler.');
    } else {
      this.setzeStatus(this.offeneRunden > 0 ? 'denkt' : 'bereit');
    }
  }
}
