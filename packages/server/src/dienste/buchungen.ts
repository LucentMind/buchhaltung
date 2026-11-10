import {
  BuchungNichtAusgeglichenFehler,
  erzeugeZeilen,
  istAbschlussSchritt,
  jahrVon,
  pruefeAusgeglichen,
  steuerschluesselNachCode,
  type Buchung,
  type BuchungEingabe,
  type Herkunft,
  type Zeile,
  type ZeileEingabe,
  ZeilenFehler,
} from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { AbschlussbuchungFehler, AppFehler, NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import { belegeJeBuchung } from './belege';
import { naechsteBelegnummer } from './belegnummer';
import type { Geschaeftsjahre } from './geschaeftsjahre';
import { hatGuvZeile, projektVon, setzeProjekt, vorlageProjekt } from './projektZuordnung';
import { schreibeProtokoll } from './protokoll';

export interface BuchungsFilter {
  jahr?: number;
  konto?: string;
  text?: string;
  id?: number;
  abschlussSchritt?: string;
  herkunft?: Herkunft;
  projekt?: number | 'allgemein';
}

export interface ErstellOptionen {
  /**
   * Umgeht die Jahressperre. Nur für die Ergebnisübernahme migrierter Jahre; die Buchung wird
   * wie jede Änderung in einem abgeschlossenen Jahr protokolliert, der Status bleibt unverändert.
   */
  sperreUmgehen?: boolean;
  /** Protokoll-Begründung; wenn gesetzt, wird auch in offenen Jahren protokolliert (Aktionen des Assistenten). */
  begruendung?: string;
  /** Nur der Rechnungsdienst bucht die Ist-Schlüssel UST19_NF/UST7_NF. */
  rechnungsdienst?: boolean;
}

/** Ist-Schlüssel (nicht fällige USt) entstehen nur beim Festschreiben einer Rechnung; sonst fehlte der offene Posten, der sie fällig stellt. */
function pruefeKeineRechnungsschluessel(zeilen: ZeileEingabe[]): void {
  const z = zeilen.find((x) => x.steuerschluessel && steuerschluesselNachCode(x.steuerschluessel).nurRechnung);
  if (z) throw new ValidierungsFehler(`Steuerschlüssel ${z.steuerschluessel} ist Rechnungen vorbehalten (Ist-Versteuerung); Ausgangsrechnungen über die Seite „Rechnungen“ schreiben`);
}

interface BuchungRow {
  projekt_id: number | null;
  id: number;
  jahr: number;
  datum: string;
  belegnummer: string;
  text: string;
  herkunft: Herkunft;
  abschluss_schritt: string | null;
  storno_fuer_id: number | null;
  notiz: string | null;
}

interface ZeileRow {
  id: number;
  konto: string;
  konto_name: string;
  seite: 'soll' | 'haben';
  betrag_cent: number;
  steuerschluessel: Zeile['steuerschluessel'];
  erzeugt_durch_steuer: 0 | 1;
}

/** Wandelt die Eingabe in Zeilen und prüft den Ausgleich; Fachfehler werden zu ValidierungsFehler. */
function zeilenAus(eingabe: BuchungEingabe): ZeileEingabe[] {
  let zeilen: ZeileEingabe[];
  try {
    zeilen = eingabe.art === 'einfach' ? erzeugeZeilen(eingabe) : eingabe.zeilen;
  } catch (e) {
    if (e instanceof ZeilenFehler) throw new ValidierungsFehler(e.message);
    throw e;
  }
  try {
    pruefeAusgeglichen(zeilen);
  } catch (e) {
    if (e instanceof BuchungNichtAusgeglichenFehler) {
      throw new ValidierungsFehler(e.message, { sollCent: e.sollCent, habenCent: e.habenCent });
    }
    if (e instanceof Error && e.message.includes('mindestens zwei Zeilen')) throw new ValidierungsFehler(e.message);
    throw e;
  }
  return zeilen;
}

export class Buchungen {
  constructor(
    private readonly db: Db,
    private readonly jahre: Geschaeftsjahre,
  ) {}

  erstellen(eingabe: BuchungEingabe, herkunft: Herkunft = 'manuell', abschlussSchritt: string | null = null, optionen: ErstellOptionen = {}): Buchung {
    return this.erstellenIntern(eingabe, herkunft, abschlussSchritt, null, optionen);
  }

  private erstellenIntern(
    eingabe: BuchungEingabe,
    herkunft: Herkunft,
    abschlussSchritt: string | null,
    stornoFuerId: number | null,
    optionen: ErstellOptionen,
  ): Buchung {
    const zeilen = zeilenAus(eingabe);
    if (!optionen.rechnungsdienst) pruefeKeineRechnungsschluessel(zeilen);
    const jahr = jahrVon(eingabe.datum);
    const gj = optionen.sperreUmgehen ? this.jahre.sicherstellen(jahr) : this.jahre.pruefeSchreibzugriff(jahr);
    return this.db.transaction(() => {
      const belegnummer = eingabe.belegnummer ?? naechsteBelegnummer(this.db, gj.id, eingabe.datum);
      this.pruefeBelegnummerFrei(gj.id, belegnummer, null);
      const info = this.db
        .prepare(
          `INSERT INTO buchung (geschaeftsjahr_id, datum, belegnummer, text, herkunft, abschluss_schritt, storno_fuer_id, notiz)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(gj.id, eingabe.datum, belegnummer, eingabe.text, herkunft, abschlussSchritt, stornoFuerId, eingabe.notiz ?? null);
      const id = Number(info.lastInsertRowid);
      this.schreibeZeilen(id, zeilen, herkunft === 'migration');
      this.uebernehmeProjekt(id, eingabe, herkunft, stornoFuerId);
      const buchung = this.hole(id);
      if (gj.status !== 'offen' || optionen.begruendung) {
        schreibeProtokoll(this.db, { geschaeftsjahrId: gj.id, buchungId: id, aktion: 'erstellt', nachher: buchung, begruendung: optionen.begruendung ?? null });
      }
      return buchung;
    })();
  }

  /** Storno: Projekt des Originals; sonst ausdrücklich gesetzt oder aus der Vorlage (nur wenn eine GuV-Zeile da ist). */
  private uebernehmeProjekt(id: number, eingabe: BuchungEingabe, herkunft: Herkunft, stornoFuerId: number | null): void {
    if (stornoFuerId !== null) {
      const p = projektVon(this.db, stornoFuerId);
      if (p !== null) setzeProjekt(this.db, id, p, 'storno', { pruefeAktiv: false });
      return;
    }
    if (eingabe.projektId !== undefined) {
      if (eingabe.projektId !== null) setzeProjekt(this.db, id, eingabe.projektId, herkunft === 'bankimport' ? 'bankimport' : 'erfassung');
      return;
    }
    const ausVorlage = eingabe.art === 'einfach' ? vorlageProjekt(this.db, eingabe.vorlageId) : null;
    if (ausVorlage !== null && hatGuvZeile(this.db, id)) setzeProjekt(this.db, id, ausVorlage, 'vorlage', { pruefeAktiv: false });
  }

  aendern(id: number, eingabe: BuchungEingabe, begruendung?: string): Buchung {
    const vorher = this.hole(id);
    this.pruefeKeineAbschlussbuchung(vorher);
    this.pruefeKeinRechnungsbezug(id);
    const zeilen = zeilenAus(eingabe);
    pruefeKeineRechnungsschluessel(zeilen);
    const gjAlt = this.jahre.pruefeSchreibzugriff(vorher.jahr);
    const neuesJahr = jahrVon(eingabe.datum);
    const gjNeu = neuesJahr === vorher.jahr ? gjAlt : this.jahre.pruefeSchreibzugriff(neuesJahr);
    return this.db.transaction(() => {
      let belegnummer = eingabe.belegnummer ?? vorher.belegnummer;
      if (
        eingabe.belegnummer === undefined &&
        /^\d{4}-\d{2}-\d{3}$/.test(vorher.belegnummer) &&
        vorher.belegnummer.slice(0, 7) !== eingabe.datum.slice(0, 7)
      ) {
        belegnummer = naechsteBelegnummer(this.db, gjNeu.id, eingabe.datum);
      }
      this.pruefeBelegnummerFrei(gjNeu.id, belegnummer, id);
      this.db
        .prepare(
          `UPDATE buchung SET geschaeftsjahr_id = ?, datum = ?, belegnummer = ?, text = ?, notiz = ?, geaendert_am = ?
           WHERE id = ?`,
        )
        .run(gjNeu.id, eingabe.datum, belegnummer, eingabe.text, eingabe.notiz ?? null, new Date().toISOString(), id);
      this.db.prepare('DELETE FROM buchungszeile WHERE buchung_id = ?').run(id);
      this.schreibeZeilen(id, zeilen);
      if (eingabe.projektId !== undefined) setzeProjekt(this.db, id, eingabe.projektId, 'erfassung');
      else if (projektVon(this.db, id) !== null && !hatGuvZeile(this.db, id)) setzeProjekt(this.db, id, null, 'erfassung');
      const nachher = this.hole(id);
      if (gjAlt.status !== 'offen' || begruendung) {
        schreibeProtokoll(this.db, { geschaeftsjahrId: gjAlt.id, buchungId: id, aktion: 'geaendert', vorher, nachher, begruendung: begruendung ?? null });
      }
      if (gjNeu.id !== gjAlt.id && (gjNeu.status !== 'offen' || begruendung)) {
        schreibeProtokoll(this.db, { geschaeftsjahrId: gjNeu.id, buchungId: id, aktion: 'geaendert', vorher, nachher, begruendung: begruendung ?? null });
      }
      return nachher;
    })();
  }

  loeschen(id: number, begruendung?: string): void {
    const vorher = this.hole(id);
    this.pruefeKeineAbschlussbuchung(vorher);
    this.pruefeKeinRechnungsbezug(id);
    this.loeschenIntern(vorher, begruendung);
  }

  /** Löscht eine Abschlussbuchung; nur der Abschlussablauf ruft das beim Ersetzen eines Schritts auf. sperreUmgehen nur für die Ergebnisübernahme. */
  loeschenAbschlussbuchung(id: number, optionen: ErstellOptionen = {}): void {
    const vorher = this.hole(id);
    if (vorher.herkunft !== 'abschluss' && !istAbschlussSchritt(vorher.abschlussSchritt)) {
      throw new ValidierungsFehler(`Buchung ${vorher.belegnummer} ist keine Abschlussbuchung`);
    }
    this.loeschenIntern(vorher, undefined, optionen.sperreUmgehen);
  }

  private loeschenIntern(vorher: Buchung, begruendung?: string, sperreUmgehen = false): void {
    const gj = sperreUmgehen ? this.jahre.sicherstellen(vorher.jahr) : this.jahre.pruefeSchreibzugriff(vorher.jahr);
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM buchung WHERE id = ?').run(vorher.id);
      if (gj.status !== 'offen' || begruendung) {
        schreibeProtokoll(this.db, { geschaeftsjahrId: gj.id, buchungId: vorher.id, aktion: 'geloescht', vorher, begruendung: begruendung ?? null });
      }
    })();
  }

  stornieren(id: number, datum?: string, begruendung?: string, optionen: { rechnungsdienst?: boolean } = {}): Buchung {
    const original = this.hole(id);
    this.pruefeKeineAbschlussbuchung(original);
    if (!optionen.rechnungsdienst) this.pruefeKeinRechnungsbezug(id);
    if (original.stornoFuerId !== null) throw new ValidierungsFehler('Eine Stornobuchung kann nicht storniert werden');
    const bereits = this.db.prepare('SELECT id FROM buchung WHERE storno_fuer_id = ?').get(id);
    if (bereits) throw new ValidierungsFehler('Buchung ist bereits storniert');
    return this.db.transaction(() =>
      this.erstellenIntern(
        {
          art: 'manuell',
          datum: datum ?? original.datum,
          text: `Storno: ${original.text}`.slice(0, 200),
          zeilen: original.zeilen.map((z) => ({
            konto: z.konto,
            seite: z.seite === 'soll' ? 'haben' : 'soll',
            betragCent: z.betragCent,
            steuerschluessel: z.steuerschluessel,
            erzeugtDurchSteuer: z.erzeugtDurchSteuer,
          })),
        },
        'manuell',
        null,
        id,
        { begruendung, ...(optionen.rechnungsdienst ? { rechnungsdienst: true } : {}) },
      ),
    )();
  }

  hole(id: number): Buchung {
    const b = this.liste({ id })[0];
    if (!b) throw new NichtGefundenFehler(`Buchung ${id}`);
    return b;
  }

  liste(filter: BuchungsFilter = {}): Buchung[] {
    const bedingungen: string[] = [];
    const params: unknown[] = [];
    if (filter.id !== undefined) {
      bedingungen.push('b.id = ?');
      params.push(filter.id);
    }
    if (filter.jahr !== undefined) {
      bedingungen.push('g.jahr = ?');
      params.push(filter.jahr);
    }
    if (filter.text) {
      bedingungen.push('b.text LIKE ?');
      params.push(`%${filter.text}%`);
    }
    if (filter.konto) {
      bedingungen.push(
        'EXISTS (SELECT 1 FROM buchungszeile z2 JOIN konto k2 ON k2.id = z2.konto_id WHERE z2.buchung_id = b.id AND k2.nummer = ?)',
      );
      params.push(filter.konto);
    }
    if (filter.abschlussSchritt !== undefined) {
      bedingungen.push('b.abschluss_schritt = ?');
      params.push(filter.abschlussSchritt);
    }
    if (filter.herkunft !== undefined) {
      bedingungen.push('b.herkunft = ?');
      params.push(filter.herkunft);
    }
    if (filter.projekt !== undefined) {
      if (filter.projekt === 'allgemein') bedingungen.push('bp.projekt_id IS NULL');
      else {
        bedingungen.push('bp.projekt_id = ?');
        params.push(filter.projekt);
      }
    }
    const where = bedingungen.length > 0 ? `WHERE ${bedingungen.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT b.id, g.jahr, b.datum, b.belegnummer, b.text, b.herkunft, b.abschluss_schritt, b.storno_fuer_id, b.notiz, bp.projekt_id
         FROM buchung b JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id LEFT JOIN buchung_projekt bp ON bp.buchung_id = b.id
         ${where} ORDER BY b.datum, b.belegnummer, b.id`,
      )
      .all(...params) as BuchungRow[];
    const zeilenStmt = this.db.prepare(
      `SELECT z.id, k.nummer AS konto, k.name AS konto_name, z.seite, z.betrag_cent, s.code AS steuerschluessel, z.erzeugt_durch_steuer
       FROM buchungszeile z JOIN konto k ON k.id = z.konto_id
       LEFT JOIN steuerschluessel s ON s.id = z.steuerschluessel_id
       WHERE z.buchung_id = ? ORDER BY CASE z.seite WHEN 'soll' THEN 0 ELSE 1 END, z.id`,
    );
    const belege = belegeJeBuchung(this.db, rows.map((r) => r.id));
    return rows.map((r) => ({
      id: r.id,
      jahr: r.jahr,
      datum: r.datum,
      belegnummer: r.belegnummer,
      text: r.text,
      herkunft: r.herkunft,
      abschlussSchritt: r.abschluss_schritt,
      stornoFuerId: r.storno_fuer_id,
      notiz: r.notiz,
      belege: belege.get(r.id) ?? [],
      projektId: r.projekt_id,
      zeilen: (zeilenStmt.all(r.id) as ZeileRow[]).map((z) => ({
        id: z.id,
        konto: z.konto,
        kontoName: z.konto_name,
        seite: z.seite,
        betragCent: z.betrag_cent,
        steuerschluessel: z.steuerschluessel,
        erzeugtDurchSteuer: z.erzeugt_durch_steuer === 1,
      })),
    }));
  }

  /** Abschlussbuchungen (herkunft abschluss) und die per Ergebnisübernahme erzeugten Schritte (herkunft migration, Schritt ergebnis/verwendung) sind manuell tabu. */
  private pruefeKeineAbschlussbuchung(b: Buchung): void {
    if (b.herkunft === 'abschluss' || istAbschlussSchritt(b.abschlussSchritt)) throw new AbschlussbuchungFehler();
  }

  /**
   * Buchungen zu Rechnungen und Zahlungszuordnungen ändert nur der Rechnungsdienst. Eine fremde, nur zugeordnete
   * Zahlung (buchung_eigen = 0) ist wieder frei, sobald ihre Zuordnungen sich zu null aufheben.
   */
  private pruefeKeinRechnungsbezug(id: number): void {
    const r = this.db
      .prepare(`SELECT nummer FROM rechnung WHERE buchung_id = ?
                UNION ALL SELECT MAX(r.nummer) FROM zahlung_zuordnung z LEFT JOIN rechnung r ON r.id = z.rechnung_id WHERE z.buchung_id = ?
                  GROUP BY z.buchung_id HAVING SUM(z.betrag_cent) <> 0 OR MAX(z.buchung_eigen) = 1
                UNION ALL SELECT r.nummer FROM zahlung_zuordnung z LEFT JOIN rechnung r ON r.id = z.rechnung_id WHERE z.umbuchung_id = ?
                LIMIT 1`)
      .get(id, id, id) as { nummer: string | null } | undefined;
    if (r) throw new AppFehler('RECHNUNGSBUCHUNG', `Die Buchung gehört zu ${r.nummer ? `Rechnung ${r.nummer}` : 'einem Kundenguthaben'}; Änderungen über die Seite „Rechnungen“`, 409);
  }

  private pruefeBelegnummerFrei(geschaeftsjahrId: number, belegnummer: string, ausserId: number | null): void {
    const treffer = this.db
      .prepare('SELECT id FROM buchung WHERE geschaeftsjahr_id = ? AND belegnummer = ?')
      .get(geschaeftsjahrId, belegnummer) as { id: number } | undefined;
    if (treffer && treffer.id !== ausserId) throw new ValidierungsFehler(`Belegnummer ${belegnummer} ist in diesem Jahr bereits vergeben`);
  }

  private schreibeZeilen(buchungId: number, zeilen: ZeileEingabe[], inaktiveErlaubt = false): void {
    const konto = this.db.prepare('SELECT id, aktiv FROM konto WHERE nummer = ?');
    const schluessel = this.db.prepare('SELECT id FROM steuerschluessel WHERE code = ?');
    const insert = this.db.prepare(
      `INSERT INTO buchungszeile (buchung_id, konto_id, seite, betrag_cent, steuerschluessel_id, erzeugt_durch_steuer)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const z of zeilen) {
      const k = konto.get(z.konto) as { id: number; aktiv: 0 | 1 } | undefined;
      if (!k) throw new ValidierungsFehler(`Konto ${z.konto} existiert nicht`);
      if (k.aktiv === 0 && !inaktiveErlaubt) throw new ValidierungsFehler(`Konto ${z.konto} ist inaktiv`);
      const s = z.steuerschluessel ? (schluessel.get(z.steuerschluessel) as { id: number } | undefined) : undefined;
      insert.run(buchungId, k.id, z.seite, z.betragCent, s?.id ?? null, z.erzeugtDurchSteuer ? 1 : 0);
    }
  }
}
