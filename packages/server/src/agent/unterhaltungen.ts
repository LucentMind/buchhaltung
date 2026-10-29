import { FEHLER_SDK, FEHLER_SITZUNG_BEENDET, type KontextEingabe } from '@buchhaltung/agent';
import { FEHLER_ANMELDUNG_FEHLT, type AgentAnhang, type AgentNachricht, type AgentStatus, type AgentUnterhaltung, type Anmeldequelle, type Ereignis, type FreigabeAnfrage, type FreigabeAntwort, type Modell, type NummeriertesEreignis, type Rueckfrage, type Seitenkontext, type SitzungStatus } from '@buchhaltung/shared';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Dienste } from '../app';
import type { Db } from '../db/connect';
import { leseAgentEinstellungen } from '../dienste/agentEinstellungen';
import { BELEG_MAX_BYTES, erkenneMime } from '../dienste/belege';
import { AppFehler, NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import { datumBerlin } from '../zeit';
import type { AgentLaufzeit, LaufzeitFabrik } from './laufzeit';
import { erstellePort } from './port';
import type { AgentSpeicher, UnterhaltungPatch } from './speicher';

const PUFFER_GROESSE = 500;
const LEERLAUF_MS = 30 * 60 * 1000;
const MAX_ANHAENGE = 20;
/** Untergrenze für maxBudgetUsd, wenn das Budget der Unterhaltung aufgebraucht ist; das SDK meldet dann sofort error_max_budget_usd. */
const MIN_BUDGET_USD = 0.01;
const ENDUNG: Record<AgentAnhang['mime'], string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' };
const BESCHAEFTIGT: ReadonlySet<SitzungStatus> = new Set(['denkt', 'werkzeug', 'wartet_auf_freigabe']);

export interface NachrichtEingabe { text: string; anhangIds: number[]; kontext: Seitenkontext }

type Sender = (e: NummeriertesEreignis) => void;
type RundeEnde = Extract<Ereignis, { art: 'runde_ende' }>;

/**
 * Ereignisstrom einer Unterhaltung; lebt unabhängig von der Laufzeit, damit SSE-Abonnenten schon vor dem ersten
 * Senden und über Neustarts der Laufzeit hinweg verbunden bleiben und die Nummern fortlaufend sind.
 */
interface Kanal {
  nr: number;
  puffer: NummeriertesEreignis[];
  abonnenten: Set<Sender>;
}

/** Eine gestartete Laufzeit (ein SDK-Prozess) mit dem Stand, den die Kostenrechnung braucht. */
interface Laufend {
  laufzeit: AgentLaufzeit;
  leerlauf: NodeJS.Timeout | null;
  /** Zuletzt gemeldetes total_cost_usd dieses SDK-Prozesses; null bis zum ersten runde_ende. */
  sdkStand: number | null;
  /** sdkSessionId, mit der dieser Prozess gestartet wurde (resume). */
  startSessionId: string | null;
  /** Das SDK hat das gespeicherte Transkript fortgesetzt; total_cost_usd beginnt dann bei kostenBasisUsd der Laufzeit. */
  fortgesetzt: boolean;
  /** Dieser SDK-Prozess hat ein init gemeldet. */
  initErhalten: boolean;
  /** Budget geändert oder Modellwechsel gescheitert: beim nächsten Senden neu starten (sofern keine Runde läuft). */
  neustart: boolean;
}

function fehlerText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Hält laufende Sitzungen, nummeriert Ereignisse, verteilt sie an SSE-Abonnenten und schreibt den Verlauf. */
export class Unterhaltungen {
  private readonly laufend = new Map<number, Laufend>();
  private readonly kanaele = new Map<number, Kanal>();
  private letzteAnmeldequelle: Anmeldequelle = 'unbekannt';

  constructor(
    private readonly db: Db,
    private readonly dienste: Dienste,
    private readonly speicher: AgentSpeicher,
    private readonly fabrik: LaufzeitFabrik,
    private readonly arbeitsordner: string,
  ) {}

  liste(): AgentUnterhaltung[] {
    return this.speicher.unterhaltungen();
  }

  anlegen(modell?: Modell): AgentUnterhaltung {
    const e = leseAgentEinstellungen(this.db);
    return this.speicher.unterhaltungAnlegen(modell ?? e.modell, e.budgetUsd);
  }

  hole(id: number): { unterhaltung: AgentUnterhaltung; nachrichten: AgentNachricht[]; anhaenge: AgentAnhang[]; offeneAnfragen: (FreigabeAnfrage | Rueckfrage)[]; status: SitzungStatus } {
    const l = this.laufend.get(id);
    return {
      unterhaltung: this.speicher.unterhaltung(id),
      nachrichten: this.speicher.nachrichten(id),
      anhaenge: this.speicher.anhaenge(id),
      offeneAnfragen: l?.laufzeit.offeneAnfragen() ?? [],
      status: l?.laufzeit.status ?? 'bereit',
    };
  }

  /**
   * Modell wird in der laufenden Sitzung umgestellt; scheitert das, startet das nächste Senden neu.
   * Ein neues Budget gilt ab dem nächsten Start, weil maxBudgetUsd beim Start des SDK-Prozesses festliegt.
   */
  async aendern(id: number, patch: Pick<UnterhaltungPatch, 'titel' | 'modell' | 'budgetUsd'>): Promise<AgentUnterhaltung> {
    const u = this.speicher.unterhaltungAendern(id, patch);
    const l = this.laufend.get(id);
    if (!l) return u;
    if (patch.budgetUsd !== undefined) l.neustart = true;
    if (patch.modell) {
      try {
        await l.laufzeit.setzeModell(patch.modell);
      } catch {
        l.neustart = true;
      }
    }
    return u;
  }

  loeschen(id: number): void {
    this.speicher.unterhaltung(id);
    this.stoppe(id);
    this.kanaele.delete(id);
    for (const pfad of this.speicher.anhangPfade(id)) rmSync(pfad, { force: true });
    rmSync(join(this.arbeitsordner, String(id)), { recursive: true, force: true });
    this.speicher.unterhaltungLoeschen(id);
  }

  sende(id: number, e: NachrichtEingabe): void {
    const u = this.speicher.unterhaltung(id);
    const anhaenge = e.anhangIds.map((aid) => {
      const a = this.speicher.anhang(aid);
      if (a.unterhaltungId !== id) throw new NichtGefundenFehler(`Anhang ${aid}`);
      return { id: a.id, dateiname: a.dateiname, mime: a.mime, groesseBytes: a.groesseBytes, pfad: a.pfad, belegSha256: a.belegSha256 };
    });
    const jahrStatus = this.dienste.jahre.hole(e.kontext.jahr)?.status ?? 'offen';
    const kontext: KontextEingabe = { heute: datumBerlin(this.dienste.jetzt()), kontext: e.kontext, jahrStatus, anhaenge };
    this.speicher.nachrichtSchreiben(id, 'nutzer', { text: e.text, anhangIds: e.anhangIds, kontext: e.kontext });
    this.speicher.titelSetzenFallsLeer(id, e.text);
    this.starteFallsNoetig(u).laufzeit.sende({ text: e.text, kontext });
    this.leerlaufNeu(id);
  }

  /** Spielt gepufferte Ereignisse nach `abNr` nach und meldet alle folgenden; auch ohne laufende Sitzung. */
  abonniere(id: number, abNr: number, sender: Sender): () => void {
    this.speicher.unterhaltung(id);
    const k = this.kanal(id);
    // Last-Event-ID aus einer früheren Serverlaufzeit: weiterzählen, sonst verwirft der Client die neuen Nummern.
    if (abNr > k.nr) k.nr = abNr;
    for (const e of k.puffer) if (e.nr > abNr) this.zustellen(sender, e);
    k.abonnenten.add(sender);
    return () => {
      k.abonnenten.delete(sender);
      this.kanalAufraeumen(id);
    };
  }

  freigabe(id: number, anfrageId: string, antwort: FreigabeAntwort): void {
    this.speicher.unterhaltung(id);
    const l = this.laufend.get(id);
    if (!l || !l.laufzeit.antworteFreigabe(anfrageId, antwort)) {
      throw new AppFehler('FREIGABE_VERFALLEN', 'Die Anfrage ist nicht mehr offen; bitte die Bitte an den Assistenten wiederholen.', 409);
    }
    this.leerlaufNeu(id);
  }

  /** Scheitert interrupt() des SDK, läuft die Runde weiter; das wird als Fehlerereignis gemeldet und als 502 geworfen. */
  async unterbrechen(id: number): Promise<void> {
    this.speicher.unterhaltung(id);
    const l = this.laufend.get(id);
    if (!l) return;
    try {
      await l.laufzeit.unterbrechen();
    } catch (e) {
      const text = `Abbrechen fehlgeschlagen, die Runde läuft weiter: ${fehlerText(e)}`;
      this.verarbeite(id, l, { art: 'fehler', code: 'UNTERBRECHEN', text });
      throw new AppFehler('UNTERBRECHEN', text, 502);
    }
  }

  anhangSpeichern(id: number, dateiname: string, daten: Buffer): AgentAnhang {
    this.speicher.unterhaltung(id);
    if (daten.length === 0) throw new ValidierungsFehler('Datei ist leer');
    if (daten.length > BELEG_MAX_BYTES) throw new AppFehler('BELEG_GROESSE', 'Datei ist größer als 20 MB', 400);
    const mime = erkenneMime(daten);
    if (!mime || mime === 'application/xml') throw new AppFehler('BELEG_TYP', 'Nur PDF, PNG und JPEG sind als Anhang erlaubt', 400);
    if (this.speicher.anhaenge(id).length >= MAX_ANHAENGE) throw new ValidierungsFehler(`Höchstens ${MAX_ANHAENGE} Anhänge je Unterhaltung`);
    const ordner = join(this.arbeitsordner, String(id));
    mkdirSync(ordner, { recursive: true });
    const name = dateiname.replace(/[\\/]/g, '_').slice(0, 200) || `anhang.${ENDUNG[mime]}`;
    const vorlaeufig = this.speicher.anhangAnlegen(id, name, mime, daten.length, join(ordner, 'wird-gesetzt'));
    const pfad = join(ordner, `${vorlaeufig.id}.${ENDUNG[mime]}`);
    writeFileSync(pfad, daten);
    this.db.prepare('UPDATE agent_anhang SET pfad = ? WHERE id = ?').run(pfad, vorlaeufig.id);
    return this.speicher.anhang(vorlaeufig.id);
  }

  /** Löscht Anhangdateien ohne Belegverknüpfung, die älter als `tage` sind; liefert die Anzahl. */
  anhaengeAufraeumen(tage: number): number {
    const grenze = Date.now() - tage * 24 * 60 * 60 * 1000;
    let n = 0;
    for (const u of this.speicher.unterhaltungen()) {
      for (const a of this.speicher.anhaenge(u.id)) {
        if (a.belegSha256 || Date.parse(a.erstelltAm) > grenze) continue;
        rmSync(this.speicher.anhang(a.id).pfad, { force: true });
        this.db.prepare('DELETE FROM agent_anhang WHERE id = ?').run(a.id);
        n++;
      }
    }
    return n;
  }

  arbeitsordnerGroesse(): number {
    if (!existsSync(this.arbeitsordner)) return 0;
    let summe = 0;
    const lauf = (ordner: string) => {
      for (const name of readdirSync(ordner)) {
        const p = join(ordner, name);
        const s = statSync(p);
        if (s.isDirectory()) lauf(p);
        else summe += s.size;
      }
    };
    lauf(this.arbeitsordner);
    return summe;
  }

  status(): AgentStatus {
    const e = leseAgentEinstellungen(this.db);
    return {
      anmeldequelle: this.letzteAnmeldequelle,
      sdkVersion: null,
      standardModell: e.modell,
      budgetUsd: e.budgetUsd,
      laufendeSitzungen: [...this.laufend.values()].filter((l) => l.laufzeit.laeuft).length,
    };
  }

  beendeAlle(): void {
    for (const id of [...this.laufend.keys()]) this.beende(id);
  }

  private kanal(id: number): Kanal {
    let k = this.kanaele.get(id);
    if (!k) {
      k = { nr: 0, puffer: [], abonnenten: new Set() };
      this.kanaele.set(id, k);
    }
    return k;
  }

  /** Ohne Laufzeit und ohne Abonnenten braucht niemand den Puffer; ein späterer Client meldet seine Last-Event-ID. */
  private kanalAufraeumen(id: number): void {
    const k = this.kanaele.get(id);
    if (k && k.abonnenten.size === 0 && !this.laufend.has(id)) this.kanaele.delete(id);
  }

  /** Beendet die Laufzeit; der Kanal bleibt (für Neustart oder verbundene Abonnenten). */
  private stoppe(id: number): void {
    const l = this.laufend.get(id);
    if (!l) return;
    if (l.leerlauf) clearTimeout(l.leerlauf);
    this.laufend.delete(id);
    // Nach dem Entfernen: Ereignisse beim Beenden (verfallene Freigaben) werden noch verbucht, verlängern aber keinen Leerlauf.
    l.laufzeit.beenden();
  }

  private beende(id: number): void {
    this.stoppe(id);
    this.kanalAufraeumen(id);
  }

  private leerlaufNeu(id: number): void {
    const l = this.laufend.get(id);
    if (!l) return;
    if (l.leerlauf) clearTimeout(l.leerlauf);
    l.leerlauf = setTimeout(() => this.beende(id), LEERLAUF_MS);
    l.leerlauf.unref?.();
  }

  private starteFallsNoetig(u: AgentUnterhaltung): Laufend {
    const vorhanden = this.laufend.get(u.id);
    if (vorhanden && vorhanden.laufzeit.laeuft && !(vorhanden.neustart && !BESCHAEFTIGT.has(vorhanden.laufzeit.status))) return vorhanden;
    this.stoppe(u.id);
    this.kanal(u.id);
    mkdirSync(join(this.arbeitsordner, String(u.id)), { recursive: true });
    const eintrag: Laufend = {
      laufzeit: undefined as unknown as AgentLaufzeit,
      leerlauf: null,
      sdkStand: null,
      startSessionId: u.sdkSessionId,
      fortgesetzt: false,
      initErhalten: false,
      neustart: false,
    };
    eintrag.laufzeit = this.fabrik({
      unterhaltungId: u.id,
      modell: u.modell,
      // Budget gilt je Unterhaltung, maxBudgetUsd des SDK nur je Prozess (ohne den beim resume übernommenen
      // Stand): nur den Rest freigeben. Das passt zur Rechnung in rundenKosten(), die je Prozess nur den Zuwachs zählt.
      budgetUsd: Math.max(MIN_BUDGET_USD, u.budgetUsd - u.kostenUsd),
      arbeitsordner: this.arbeitsordner,
      sdkSessionId: u.sdkSessionId,
      port: erstellePort(this.dienste, this.speicher, u.id),
      melde: (e) => this.verarbeite(u.id, eintrag, e),
    });
    this.laufend.set(u.id, eintrag);
    return eintrag;
  }

  /** Läuft im Callback der Sitzung und wirft nie: eine Ausnahme hier würde die SDK-Schleife der Sitzung abbrechen. */
  private verarbeite(id: number, l: Laufend, roh: Ereignis): void {
    let e = roh;
    if (e.art === 'init') {
      l.initErhalten = true;
      if (l.startSessionId !== null && e.sdkSessionId === l.startSessionId) l.fortgesetzt = true;
    }
    try {
      if (e.art === 'runde_ende') e = this.rundenKosten(id, l, e);
      this.persistiere(id, l, e);
    } catch (fehler) {
      // Etwa ein spätes Ereignis einer gelöschten Unterhaltung; der Verlauf ist dann ohnehin weg.
      if (!(fehler instanceof NichtGefundenFehler)) console.error(`Assistent: Ereignis ${e.art} der Unterhaltung ${id} nicht gespeichert:`, fehler);
    }
    const k = this.kanaele.get(id);
    if (k) {
      const n: NummeriertesEreignis = { ...e, nr: ++k.nr, unterhaltungId: id, zeitpunkt: new Date().toISOString() };
      k.puffer.push(n);
      if (k.puffer.length > PUFFER_GROESSE) k.puffer.splice(0, k.puffer.length - PUFFER_GROESSE);
      for (const s of k.abonnenten) this.zustellen(s, n);
    }
    if (this.laufend.get(id) === l) this.leerlaufNeu(id);
  }

  private zustellen(sender: Sender, e: NummeriertesEreignis): void {
    try {
      sender(e);
    } catch {
      // Abgerissene Verbindung; der Abonnent meldet sich über close selbst ab.
    }
  }

  /**
   * total_cost_usd (in runde_ende beider Felder der Sitzung) ist kumuliert je query()-Aufruf. Nach resume beginnt
   * er beim Stand des letzten cost-state im Transkript (kostenBasisUsd), den das SDK nur beim geordneten Beenden
   * schreibt; nach einem Abbruch (Serverneustart) bei 0 oder einem älteren Stand. Darum zählt je Prozess nur der
   * Zuwachs: Runde = gemeldet − voriger Stand desselben Prozesses (beim ersten Ergebnis kostenBasisUsd),
   * Unterhaltung = gespeicherter Stand + Runde. Liegt das erste Ergebnis unter kostenBasisUsd, hat das SDK den Stand
   * nicht übernommen und zählt ab 0; ein späterer Rückgang (genulltes Ergebnis bei Absturz) zählt nicht.
   */
  private rundenKosten(id: number, l: Laufend, e: RundeEnde): RundeEnde {
    const bisher = this.speicher.unterhaltung(id).kostenUsd;
    const gemeldet = e.kostenGesamtUsd;
    let vorher = l.sdkStand ?? (l.fortgesetzt ? l.laufzeit.kostenBasisUsd : 0);
    if (l.sdkStand === null && gemeldet < vorher) vorher = 0;
    const runde = Math.max(0, gemeldet - vorher);
    // Ein (genulltes) Ergebnis vor dem init eines resume legt den Stand nicht fest; erst das init sagt, ob resume gelang.
    if (l.initErhalten || l.startSessionId === null) l.sdkStand = Math.max(vorher, gemeldet);
    return { ...e, kostenUsd: runde, kostenGesamtUsd: bisher + runde };
  }

  private persistiere(id: number, l: Laufend, e: Ereignis): void {
    switch (e.art) {
      case 'init':
        this.letzteAnmeldequelle = e.anmeldequelle;
        this.speicher.unterhaltungAendern(id, { sdkSessionId: e.sdkSessionId, anmeldequelle: e.anmeldequelle });
        return;
      case 'nachricht':
        this.speicher.nachrichtSchreiben(id, 'assistent', { nachrichtId: e.nachrichtId, text: e.text }, e.nachrichtId);
        return;
      case 'werkzeug_start':
        this.speicher.nachrichtSchreiben(id, 'werkzeug', { toolUseId: e.toolUseId, tool: e.tool, eingabe: e.eingabe, ok: null, ergebnisKurz: null, dauerMs: null }, e.toolUseId);
        return;
      case 'werkzeug_ende': {
        const alt = this.speicher.nachrichten(id).find((n) => n.referenz === e.toolUseId)?.inhalt as Record<string, unknown> | undefined;
        this.speicher.nachrichtAktualisieren(id, e.toolUseId, { ...(alt ?? { toolUseId: e.toolUseId, tool: '?', eingabe: {} }), ok: e.ok, ergebnisKurz: e.ergebnisKurz, dauerMs: e.dauerMs });
        return;
      }
      case 'freigabe_anfrage':
        this.speicher.nachrichtSchreiben(id, 'freigabe', { ...e, art: undefined, ergebnis: null }, e.anfrageId);
        return;
      case 'rueckfrage':
        this.speicher.nachrichtSchreiben(id, 'rueckfrage', { ...e, art: undefined, ergebnis: null, antworten: null }, e.anfrageId);
        return;
      case 'freigabe_erledigt': {
        const alt = this.speicher.nachrichten(id).find((n) => n.referenz === e.anfrageId)?.inhalt as Record<string, unknown> | undefined;
        if (alt) this.speicher.nachrichtAktualisieren(id, e.anfrageId, { ...alt, ergebnis: e.ergebnis, ...(e.eingabe ? { eingabe: e.eingabe } : {}) });
        return;
      }
      case 'runde_ende':
        // Schon von rundenKosten() umgerechnet: kostenUsd ist die Runde, kostenGesamtUsd die Unterhaltung.
        this.speicher.nachrichtSchreiben(id, 'runde', { kostenUsd: e.kostenUsd, tokens: e.tokens, dauerMs: e.dauerMs, subtype: e.subtype });
        if (e.kostenGesamtUsd > this.speicher.unterhaltung(id).kostenUsd) this.speicher.unterhaltungAendern(id, { kostenUsd: e.kostenGesamtUsd });
        return;
      case 'fehler':
        this.speicher.nachrichtSchreiben(id, 'fehler', { code: e.code, text: e.text });
        if (e.code === FEHLER_ANMELDUNG_FEHLT) {
          // Für /status und das Banner der Oberfläche; das nächste init mit Anmeldung überschreibt das wieder.
          this.letzteAnmeldequelle = 'fehlt';
          this.speicher.unterhaltungAendern(id, { anmeldequelle: 'fehlt' });
        }
        // Ein mit resume gestarteter Prozess, der vor dem init endet, findet meist sein Transkript nicht mehr
        // (etwa ohne ~/.claude nach einem Backup). Ohne Zurücksetzen scheiterte jedes weitere Senden genauso;
        // so startet das nächste Senden eine frische SDK-Sitzung, der sichtbare Verlauf bleibt.
        if ((e.code === FEHLER_SDK || e.code === FEHLER_SITZUNG_BEENDET) && l.startSessionId !== null && !l.initErhalten) {
          this.speicher.unterhaltungAendern(id, { sdkSessionId: null });
        }
        return;
      default:
        return;
    }
  }
}
