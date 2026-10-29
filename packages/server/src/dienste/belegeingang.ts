import type { BelegLesenErgebnis } from '@buchhaltung/agent';
import type { AufnahmeErgebnis, BelegEingang, BelegeingangListe, BelegeingangStatus, BelegFelder, BelegMime, BelegQuelle, BuchungsvorschlagBeleg, ErkanntDurch, ZuordnenErgebnis } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { AppFehler, NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import type { Bankimport } from './bankimport';
import { belegDateiname, type Belege } from './belege';
import { leseBelegeingangEinstellungen } from './belegeingangEinstellungen';
import { LEERE_WERTE, liesTextebene, type Textergebnis } from './belegeingangText';
import { buchungFuerZuordnung, moeglicheDoppelte, ordneZu, type Zuordnung, type ZuordnungBeleg, type ZuordnungBuchung } from './belegeingangZuordnung';
import type { Buchungen } from './buchungen';
import type { Geschaeftsjahre } from './geschaeftsjahre';

export type BelegLeser = (o: { pfad: string; modell: string; maxBudgetUsd: number }) => Promise<BelegLesenErgebnis>;

export interface BelegeingangOptionen {
  db: Db;
  belege: Belege;
  buchungen: Buchungen;
  jahre: Geschaeftsjahre;
  bankimport: Bankimport;
  leser: BelegLeser;
  jetzt: () => number;
  /** Meldet der Assistent „keine Anmeldung gefunden“? */
  agentAnmeldungFehlt?: () => boolean;
}

interface Row {
  id: number;
  sha256: string;
  dateiname: string;
  mime: BelegMime;
  groesse_bytes: number;
  quelle: BelegQuelle;
  status: BelegeingangStatus;
  hinweis: string | null;
  datum: string | null;
  betrag_cent: number | null;
  steuer_cent: number | null;
  aussteller: string | null;
  rechnungsnummer: string | null;
  erkannt_durch: ErkanntDurch | null;
  erstellt_am: string;
}

const zuordnungsBeleg = (r: Row): ZuordnungBeleg => ({ id: r.id, datum: r.datum, betragCent: r.betrag_cent, aussteller: r.aussteller, rechnungsnummer: r.rechnungsnummer });
const leerZuNull = (s: string | null | undefined): string | null | undefined => (s === '' ? null : s);

export class Belegeingang {
  private readonly db: Db;
  /** Letzter Claude-Lauf scheiterte an der Anmeldung; ein gelungener Lauf setzt das zurück. */
  private anmeldungFehltSeitLauf = false;

  constructor(private readonly o: BelegeingangOptionen) {
    this.db = o.db;
  }

  anzahl(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM beleg_eingang').get() as { n: number }).n;
  }

  /** Alle wartenden Belege mit frisch berechneten Vorschlägen. */
  liste(): BelegeingangListe {
    const rows = this.db.prepare('SELECT * FROM beleg_eingang ORDER BY id').all() as Row[];
    const belege = rows.map(zuordnungsBeleg);
    const zuordnung = ordneZu(belege, this.kandidaten());
    const doppelt = moeglicheDoppelte(belege);
    const kosten = new Map((this.db.prepare('SELECT sha256, SUM(kosten_usd) AS k FROM belegeingang_lauf GROUP BY sha256').all() as { sha256: string; k: number }[]).map((r) => [r.sha256, r.k]));
    return {
      ...leseBelegeingangEinstellungen(this.db),
      eintraege: rows.map((r) => this.mappe(r, zuordnung.get(r.id)!, doppelt.get(r.id) ?? null, kosten.get(r.sha256) ?? 0)),
      kostenMonatUsd: this.kostenMonat(),
      anmeldungFehlt: this.anmeldungFehlt(),
    };
  }

  eintrag(id: number): BelegEingang {
    const e = this.liste().eintraege.find((x) => x.id === id);
    if (!e) throw new NichtGefundenFehler(`Beleg im Eingang ${id}`);
    return e;
  }

  /** Prüft, legt die Datei ab, liest die Textebene und trägt den Beleg ein. Duplikate werden nicht aufgenommen. */
  async aufnehmen(dateiname: string, daten: Buffer, quelle: BelegQuelle = 'ablage', optionen: { ohneClaude?: boolean } = {}): Promise<AufnahmeErgebnis> {
    const { sha256, mime } = this.o.belege.pruefe(daten);
    const vorhanden = this.duplikat(sha256);
    if (vorhanden) return vorhanden;
    const text: Textergebnis = mime === 'application/pdf' ? await liesTextebene(daten) : { werte: { ...LEERE_WERTE }, erkannt: false, hinweis: 'Bild ohne Textebene' };
    this.o.belege.ablegen(daten);
    const w = text.werte;
    const etwas = w.datum !== null || w.betragCent !== null || w.aussteller !== null || w.rechnungsnummer !== null;
    let id: number;
    try {
      id = Number(
        this.db
          .prepare(
            `INSERT INTO beleg_eingang (sha256, dateiname, mime, groesse_bytes, quelle, status, hinweis, datum, betrag_cent, aussteller, rechnungsnummer, erkannt_durch, erstellt_am)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(sha256, belegDateiname(dateiname, mime), mime, daten.length, quelle, text.erkannt ? 'erkannt' : 'nicht_erkannt', text.hinweis, w.datum, w.betragCent, w.aussteller, w.rechnungsnummer, etwas ? 'text' : null, new Date(this.o.jetzt()).toISOString()).lastInsertRowid,
      );
    } catch (e) {
      // Gleichzeitiger Upload derselben Datei: die UNIQUE-Bedingung greift trotz Vorabprüfung.
      if ((e as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') return this.duplikat(sha256)!;
      throw e;
    }
    if (!optionen.ohneClaude) this.nachAufnahme(id);
    return { art: 'aufgenommen', eintrag: this.eintrag(id) };
  }

  /** Felder von Hand setzen; null leert ein Feld. Ein laufender Claude-Lauf überschreibt Handwerte danach nicht. */
  aendern(id: number, felder: BelegFelder): BelegEingang {
    const r = this.row(id);
    const datum = felder.datum !== undefined ? felder.datum : r.datum;
    const betrag = felder.betragCent !== undefined ? felder.betragCent : r.betrag_cent;
    const aussteller = leerZuNull(felder.aussteller);
    const nummer = leerZuNull(felder.rechnungsnummer);
    const erkannt = datum !== null && betrag !== null;
    const status: BelegeingangStatus = r.status === 'wird_gelesen' ? 'wird_gelesen' : erkannt ? 'erkannt' : 'nicht_erkannt';
    this.db
      .prepare(`UPDATE beleg_eingang SET datum = ?, betrag_cent = ?, aussteller = ?, rechnungsnummer = ?, erkannt_durch = 'hand', status = ?, hinweis = ? WHERE id = ?`)
      .run(datum, betrag, aussteller !== undefined ? aussteller : r.aussteller, nummer !== undefined ? nummer : r.rechnungsnummer, status, erkannt ? null : r.hinweis, id);
    return this.eintrag(id);
  }

  verwerfen(id: number): void {
    this.row(id);
    this.db.prepare('DELETE FROM beleg_eingang WHERE id = ?').run(id);
    this.o.belege.verwaisteLoeschen();
  }

  /** Hängt den Beleg über Belege.verknuepfen an (Begründung „Belegeingang“) und löscht die Eingangszeile, alles in einer Transaktion. */
  zuordnen(id: number, buchungId: number): ZuordnenErgebnis {
    const r = this.row(id);
    return this.db.transaction((): ZuordnenErgebnis => {
      if (this.db.prepare('SELECT 1 FROM beleg WHERE buchung_id = ? AND sha256 = ?').get(buchungId, r.sha256)) {
        this.db.prepare('DELETE FROM beleg_eingang WHERE id = ?').run(id);
        return { belege: this.o.belege.liste(buchungId), hingSchon: true };
      }
      const belege = this.o.belege.verknuepfen(buchungId, { sha256: r.sha256, mime: r.mime, groesseBytes: r.groesse_bytes, dateiname: r.dateiname }, 'Belegeingang');
      this.db.prepare('DELETE FROM beleg_eingang WHERE id = ?').run(id);
      return { belege, hingSchon: false };
    })();
  }

  /** Alle Belege der Stufe „sicher“ an ihren Vorschlag; ein Fehler rollt alle zurück. */
  zuordnenSichere(): { zugeordnet: number } {
    const sichere = this.liste().eintraege.filter((e) => e.stufe === 'sicher');
    this.db.transaction(() => {
      for (const e of sichere) {
        try {
          this.zuordnen(e.id, e.kandidaten[0]!.buchungId);
        } catch (err) {
          if (err instanceof AppFehler) throw new AppFehler(err.code, `„${e.dateiname}“: ${err.message}`, err.status, err.details);
          throw err;
        }
      }
    })();
    return { zugeordnet: sichere.length };
  }

  anzahlSicher(): number {
    return this.liste().eintraege.filter((e) => e.stufe === 'sicher').length;
  }

  /** Datei auf eine Buchung abgelegt: durch den Eingang (gleiche Duplikatprüfung), dann sofort zuordnen. */
  async aufnehmenUndZuordnen(dateiname: string, daten: Buffer, buchungId: number): Promise<ZuordnenErgebnis> {
    const r = await this.aufnehmen(dateiname, daten, 'ablage', { ohneClaude: true });
    if (r.art === 'aufgenommen') return this.zuordnen(r.eintrag.id, buchungId);
    if (r.ort === 'eingang') return this.zuordnen(r.eingangId, buchungId);
    if (r.buchungId === buchungId) return { belege: this.o.belege.liste(buchungId), hingSchon: true };
    throw new ValidierungsFehler(`Dieser Beleg hängt schon an Buchung ${r.belegnummer}; an weitere Buchungen über 📎 im Journal anhängen`);
  }

  /** Vorbefüllung der Buchungs-Schublade. */
  buchungsvorschlag(id: number): BuchungsvorschlagBeleg {
    const r = this.row(id);
    const text = [r.aussteller, r.rechnungsnummer ? `Rechnung ${r.rechnungsnummer}` : null].filter((s): s is string => !!s).join(' · ') || r.dateiname.replace(/\.[a-z0-9]+$/i, '');
    const v = this.o.bankimport.kontierungsVorschlag(`${r.aussteller ?? ''} ${r.rechnungsnummer ?? ''}`.trim(), r.aussteller ?? '', 'ausgabe');
    return {
      datum: r.datum,
      text: text.slice(0, 200),
      bruttoCent: r.betrag_cent,
      richtung: 'ausgabe',
      finanzkonto: '1200',
      gegenkonto: v?.gegenkonto ?? null,
      steuerschluessel: v?.steuerschluessel ?? 'KEIN',
      quelle: v ? (v.quelle === 'vorlage' ? `Vorlage ${v.name}` : v.name) : null,
    };
  }

  private row(id: number): Row {
    const r = this.db.prepare('SELECT * FROM beleg_eingang WHERE id = ?').get(id) as Row | undefined;
    if (!r) throw new NichtGefundenFehler(`Beleg im Eingang ${id}`);
    return r;
  }

  private duplikat(sha256: string): AufnahmeErgebnis | null {
    const imEingang = this.db.prepare('SELECT id FROM beleg_eingang WHERE sha256 = ?').get(sha256) as { id: number } | undefined;
    if (imEingang) return { art: 'duplikat', ort: 'eingang', eingangId: imEingang.id };
    const anBuchung = this.db.prepare('SELECT b.id, b.belegnummer FROM beleg x JOIN buchung b ON b.id = x.buchung_id WHERE x.sha256 = ? ORDER BY x.id LIMIT 1').get(sha256) as { id: number; belegnummer: string } | undefined;
    return anBuchung ? { art: 'duplikat', ort: 'buchung', buchungId: anBuchung.id, belegnummer: anBuchung.belegnummer } : null;
  }

  private kandidaten(): ZuordnungBuchung[] {
    const alle = this.o.buchungen.liste();
    const storniert = new Set(alle.flatMap((b) => (b.stornoFuerId !== null ? [b.stornoFuerId] : [])));
    const gesperrt = new Set(this.o.jahre.alle().filter((j) => j.status !== 'offen').map((j) => j.jahr));
    return alle.flatMap((b) => {
      const z = buchungFuerZuordnung(b, storniert, gesperrt);
      return z ? [z] : [];
    });
  }

  /** Kosten der Claude-Läufe im laufenden Kalendermonat (UTC). */
  private kostenMonat(): number {
    const monat = new Date(this.o.jetzt()).toISOString().slice(0, 7);
    return (this.db.prepare('SELECT COALESCE(SUM(kosten_usd), 0) AS s FROM belegeingang_lauf WHERE substr(zeitpunkt, 1, 7) = ?').get(monat) as { s: number }).s;
  }

  private anmeldungFehlt(): boolean {
    return this.anmeldungFehltSeitLauf || (this.o.agentAnmeldungFehlt?.() ?? false);
  }

  /** Nach dem Aufnehmen; im Modus „automatisch“ kommt hier die Warteschlange dazu (Task 8). */
  private nachAufnahme(id: number): void {
    void id;
  }

  private mappe(r: Row, z: Zuordnung, doppelt: number | null, kostenUsd: number): BelegEingang {
    return {
      id: r.id, sha256: r.sha256, dateiname: r.dateiname, mime: r.mime, groesseBytes: r.groesse_bytes, quelle: r.quelle, status: r.status, hinweis: r.hinweis,
      datum: r.datum, betragCent: r.betrag_cent, steuerCent: r.steuer_cent, aussteller: r.aussteller, rechnungsnummer: r.rechnungsnummer, erkanntDurch: r.erkannt_durch,
      kostenUsd, erstelltAm: r.erstellt_am, stufe: z.stufe, kandidaten: z.kandidaten, moeglichDoppeltMit: doppelt,
    };
  }
}
