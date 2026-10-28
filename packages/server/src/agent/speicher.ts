import type { AgentAnhang, AgentNachricht, AgentNachrichtArt, AgentUnterhaltung, Anmeldequelle, Modell } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { NichtGefundenFehler } from '../fehler';

interface URow { id: number; titel: string; sdk_session_id: string | null; modell: string; anmeldequelle: string; kosten_usd: number; budget_usd: number; erstellt_am: string; geaendert_am: string }
interface NRow { id: number; unterhaltung_id: number; folge: number; art: AgentNachrichtArt; inhalt_json: string; referenz: string | null; zeitpunkt: string }
interface ARow { id: number; unterhaltung_id: number; dateiname: string; mime: AgentAnhang['mime']; groesse_bytes: number; pfad: string; beleg_sha256: string | null; erstellt_am: string }

const TITEL_NEU = 'Neue Unterhaltung';
const TITEL_MAX = 70;

const mapU = (r: URow): AgentUnterhaltung => ({
  id: r.id, titel: r.titel, sdkSessionId: r.sdk_session_id, modell: r.modell as Modell, anmeldequelle: r.anmeldequelle as Anmeldequelle,
  kostenUsd: r.kosten_usd, budgetUsd: r.budget_usd, erstelltAm: r.erstellt_am, geaendertAm: r.geaendert_am,
});
const mapN = (r: NRow): AgentNachricht => ({ id: r.id, unterhaltungId: r.unterhaltung_id, folge: r.folge, art: r.art, inhalt: JSON.parse(r.inhalt_json), referenz: r.referenz, zeitpunkt: r.zeitpunkt });
const mapA = (r: ARow): AgentAnhang => ({ id: r.id, unterhaltungId: r.unterhaltung_id, dateiname: r.dateiname, mime: r.mime, groesseBytes: r.groesse_bytes, belegSha256: r.beleg_sha256, erstelltAm: r.erstellt_am });

export interface UnterhaltungPatch {
  titel?: string;
  modell?: Modell;
  budgetUsd?: number;
  sdkSessionId?: string | null;
  anmeldequelle?: Anmeldequelle;
  kostenUsd?: number;
}

/** SQLite-Zugriffe für den sichtbaren Verlauf; das SDK-Transkript liegt getrennt unter ~/.claude. */
export class AgentSpeicher {
  constructor(private readonly db: Db) {}

  /** Zeitstempel für „geändert“, nie früher als der jüngste vorhandene – die Sortierung bleibt auch innerhalb derselben Millisekunde stabil. */
  private stempel(): string {
    const letzte = (this.db.prepare('SELECT MAX(geaendert_am) AS m FROM agent_unterhaltung').get() as { m: string | null }).m;
    const jetzt = Date.now();
    const ms = letzte ? Math.max(jetzt, Date.parse(letzte) + 1) : jetzt;
    return new Date(ms).toISOString();
  }

  unterhaltungAnlegen(modell: Modell, budgetUsd: number): AgentUnterhaltung {
    const stempel = this.stempel();
    const info = this.db
      .prepare('INSERT INTO agent_unterhaltung (titel, modell, budget_usd, erstellt_am, geaendert_am) VALUES (?, ?, ?, ?, ?)')
      .run(TITEL_NEU, modell, budgetUsd, stempel, stempel);
    return this.unterhaltung(Number(info.lastInsertRowid));
  }

  unterhaltungen(): AgentUnterhaltung[] {
    return (this.db.prepare('SELECT * FROM agent_unterhaltung ORDER BY geaendert_am DESC, id DESC').all() as URow[]).map(mapU);
  }

  unterhaltung(id: number): AgentUnterhaltung {
    const r = this.db.prepare('SELECT * FROM agent_unterhaltung WHERE id = ?').get(id) as URow | undefined;
    if (!r) throw new NichtGefundenFehler(`Unterhaltung ${id}`);
    return mapU(r);
  }

  /** Idempotent: wiederholtes Setzen derselben Werte (etwa der init-Daten bei jeder Runde) ist unschädlich. */
  unterhaltungAendern(id: number, p: UnterhaltungPatch): AgentUnterhaltung {
    const alt = this.unterhaltung(id);
    this.db
      .prepare('UPDATE agent_unterhaltung SET titel = ?, modell = ?, budget_usd = ?, sdk_session_id = ?, anmeldequelle = ?, kosten_usd = ?, geaendert_am = ? WHERE id = ?')
      .run(p.titel ?? alt.titel, p.modell ?? alt.modell, p.budgetUsd ?? alt.budgetUsd, p.sdkSessionId === undefined ? alt.sdkSessionId : p.sdkSessionId, p.anmeldequelle ?? alt.anmeldequelle, p.kostenUsd ?? alt.kostenUsd, this.stempel(), id);
    return this.unterhaltung(id);
  }

  unterhaltungLoeschen(id: number): void {
    this.unterhaltung(id);
    this.db.prepare('DELETE FROM agent_unterhaltung WHERE id = ?').run(id);
  }

  /** Titel aus der ersten Nachricht, nur solange der Standardtitel steht. */
  titelSetzenFallsLeer(id: number, text: string): void {
    const u = this.unterhaltung(id);
    if (u.titel !== TITEL_NEU) return;
    const kurz = text.replace(/\s+/g, ' ').trim();
    const titel = kurz.length > TITEL_MAX ? `${kurz.slice(0, TITEL_MAX - 1)}…` : kurz || TITEL_NEU;
    this.unterhaltungAendern(id, { titel });
  }

  nachrichtSchreiben(unterhaltungId: number, art: AgentNachrichtArt, inhalt: unknown, referenz: string | null = null): AgentNachricht {
    this.unterhaltung(unterhaltungId);
    const info = this.db.transaction(() => {
      const { n } = this.db.prepare('SELECT COALESCE(MAX(folge), 0) AS n FROM agent_nachricht WHERE unterhaltung_id = ?').get(unterhaltungId) as { n: number };
      const r = this.db.prepare('INSERT INTO agent_nachricht (unterhaltung_id, folge, art, inhalt_json, referenz) VALUES (?, ?, ?, ?, ?)').run(unterhaltungId, n + 1, art, JSON.stringify(inhalt), referenz);
      this.db.prepare('UPDATE agent_unterhaltung SET geaendert_am = ? WHERE id = ?').run(this.stempel(), unterhaltungId);
      return r;
    })();
    return mapN(this.db.prepare('SELECT * FROM agent_nachricht WHERE id = ?').get(Number(info.lastInsertRowid)) as NRow);
  }

  nachrichtAktualisieren(unterhaltungId: number, referenz: string, inhalt: unknown): boolean {
    const r = this.db.prepare('UPDATE agent_nachricht SET inhalt_json = ? WHERE unterhaltung_id = ? AND referenz = ?').run(JSON.stringify(inhalt), unterhaltungId, referenz);
    return r.changes > 0;
  }

  nachrichten(unterhaltungId: number): AgentNachricht[] {
    return (this.db.prepare('SELECT * FROM agent_nachricht WHERE unterhaltung_id = ? ORDER BY folge').all(unterhaltungId) as NRow[]).map(mapN);
  }

  anhangAnlegen(unterhaltungId: number, dateiname: string, mime: AgentAnhang['mime'], groesseBytes: number, pfad: string): AgentAnhang {
    this.unterhaltung(unterhaltungId);
    const info = this.db.prepare('INSERT INTO agent_anhang (unterhaltung_id, dateiname, mime, groesse_bytes, pfad) VALUES (?, ?, ?, ?, ?)').run(unterhaltungId, dateiname, mime, groesseBytes, pfad);
    return mapA(this.db.prepare('SELECT * FROM agent_anhang WHERE id = ?').get(Number(info.lastInsertRowid)) as ARow);
  }

  anhaenge(unterhaltungId: number): AgentAnhang[] {
    return (this.db.prepare('SELECT * FROM agent_anhang WHERE unterhaltung_id = ? ORDER BY id').all(unterhaltungId) as ARow[]).map(mapA);
  }

  anhang(id: number): AgentAnhang & { pfad: string } {
    const r = this.db.prepare('SELECT * FROM agent_anhang WHERE id = ?').get(id) as ARow | undefined;
    if (!r) throw new NichtGefundenFehler(`Anhang ${id}`);
    return { ...mapA(r), pfad: r.pfad };
  }

  anhangAlsBeleg(id: number, sha256: string): void {
    this.anhang(id);
    this.db.prepare('UPDATE agent_anhang SET beleg_sha256 = ? WHERE id = ?').run(sha256, id);
  }

  /** Pfade aller Anhänge einer Unterhaltung, zum Löschen der Dateien vor dem Löschen der Zeilen. */
  anhangPfade(unterhaltungId: number): string[] {
    return (this.db.prepare('SELECT pfad FROM agent_anhang WHERE unterhaltung_id = ?').all(unterhaltungId) as { pfad: string }[]).map((r) => r.pfad);
  }
}
