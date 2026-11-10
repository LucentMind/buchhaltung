import { AltpostenEingabeSchema, berechneRechnung, ersetzePlatzhalter, formatEuro, jahrVon, pruefePflichtangaben, RechnungEntwurfSchema, verteileZahlung, type BelegMime, type Cent, type PositionEingabe, type RechnungBerechnung, type RechnungDetail, type RechnungEntwurf, type RechnungKopf, type Rechnungsdaten } from '@buchhaltung/shared';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Db } from '../../db/connect';
import { AppFehler, KonfliktFehler, NichtGefundenFehler, ValidierungsFehler } from '../../fehler';
import { erzeugeCii } from '../../export/cii';
import { datumDe } from '../../export/csv';
import { mahnungPdf, rechnungPdf } from '../../export/rechnungPdf';
import type { Belege } from '../belege';
import type { Buchungen } from '../buchungen';
import type { Geschaeftsjahre } from '../geschaeftsjahre';
import { pruefeProjektWaehlbar, setzeProjekt } from '../projektZuordnung';
import { leseStammdaten } from '../stammdaten';
import { pruefeErloeskonto } from './artikel';
import { forderungsZeilen } from './buchungszeilen';
import { istKuenftigeRechnungsnummer, leseLogo, leseRechnungEinstellung, vergebeNummer, vorschauNummer } from './einstellung';
import { leseKunde } from './kunden';
import { detail, holeRow, liste, offenCent, offenJeSatz, posEingabe, pruefeNichtVorRechnung, steuerZeilen, vorRechnungsdatum, type PosRow, type RechnungFilter, type RechnungRow } from './lesen';

export interface RechnungenOptionen {
  db: Db;
  jahre: Geschaeftsjahre;
  buchungen: Buchungen;
  belege: Belege;
  heute: () => string;
  jetzt: () => number;
}

const ZAHLUNG_GUTSCHRIFT = 'Der Betrag wird mit offenen Beträgen verrechnet oder Ihnen erstattet.';

export function plusTage(iso: string, tage: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

/**
 * Verrechnet zwei offene Posten ohne Geldbewegung: +betrag an a (Ursprung), −betrag an b (Korrektur oder Storno).
 * Die Satzanteile folgen der Korrektur; der Ursprung erhält sie gespiegelt, damit nur die korrigierten Sätze wandern.
 */
export function verrechne(db: Db, a: RechnungRow, b: RechnungRow, betragCent: Cent, datum: string): void {
  const ins = db.prepare(`INSERT INTO zahlung_zuordnung (rechnung_id, kunde_id, art, datum, betrag_cent, netto_json) VALUES (?, ?, 'verrechnung', ?, ?, ?)`);
  const kAnteile = verteileZahlung(steuerZeilen(db, b), offenJeSatz(db, b), -betragCent);
  ins.run(a.id, a.kunde_id, datum, betragCent, JSON.stringify(kAnteile.map((x) => ({ satz: x.satz, nettoCent: -x.nettoCent, steuerCent: -x.steuerCent }))));
  ins.run(b.id, b.kunde_id, datum, -betragCent, JSON.stringify(kAnteile));
}

export class Rechnungen {
  constructor(protected readonly o: RechnungenOptionen) {}

  protected get db(): Db {
    return this.o.db;
  }

  hole(id: number): RechnungDetail {
    return detail(this.db, id, this.o.heute());
  }

  liste(filter: RechnungFilter): RechnungKopf[] {
    return liste(this.db, filter, this.o.heute());
  }

  entwurfAnlegen(eingabe: unknown): RechnungDetail {
    const e = this.pruefeEntwurf(eingabe);
    const id = this.db.transaction(() => {
      const info = this.db
        .prepare(`INSERT INTO rechnung (art, status, kunde_id, rechnungsdatum, leistung_von, preisart, format) VALUES ('rechnung', 'entwurf', ?, ?, ?, ?, 'pdf')`)
        .run(e.kundeId, e.rechnungsdatum, e.leistungVon, e.preisart);
      const neu = Number(info.lastInsertRowid);
      this.schreibeEntwurf(neu, e, true);
      return neu;
    })();
    return this.hole(id);
  }

  entwurfErsetzen(id: number, eingabe: unknown): RechnungDetail {
    this.pruefeIstEntwurf(id);
    const e = this.pruefeEntwurf(eingabe);
    const row = holeRow(this.db, id);
    if (row.art === 'korrektur' && e.kundeId !== row.kunde_id) throw new ValidierungsFehler('Eine Rechnungskorrektur gehört zum Kunden der Ursprungsrechnung');
    this.db.transaction(() => this.schreibeEntwurf(id, e, false))();
    return this.hole(id);
  }

  entwurfLoeschen(id: number): void {
    this.pruefeIstEntwurf(id);
    this.db.prepare('DELETE FROM rechnung WHERE id = ?').run(id);
  }

  berechne(id: number): RechnungBerechnung {
    const row = holeRow(this.db, id);
    const jahr = Number(row.rechnungsdatum.slice(0, 4));
    const pos = this.positionsEingaben(id);
    const s = berechneRechnung(pos, row.preisart);
    const befunde = pruefePflichtangaben({
      stammdaten: leseStammdaten(this.db), einstellung: leseRechnungEinstellung(this.db, jahr), kunde: leseKunde(this.db, row.kunde_id), format: row.format,
      kaeuferreferenz: row.kaeuferreferenz, leistungVon: row.leistung_von, positionen: pos, bruttoCent: s.bruttoCent,
    });
    if ((row.art === 'korrektur' || row.art === 'storno') && row.bezug_id !== null) {
      const vor = vorRechnungsdatum(holeRow(this.db, row.bezug_id), row.rechnungsdatum);
      if (vor) befunde.push({ feld: 'rechnungsdatum', text: vor, ziel: 'rechnung' });
      // BR-CO-25: ohne Fälligkeitsdatum braucht die Gutschrift (381) Zahlungsbedingungen
      if ((row.zahlungstext ?? ZAHLUNG_GUTSCHRIFT).trim() === '') {
        befunde.push({ feld: 'zahlungstext', text: `Zahlungstext fehlt; eine ${row.art === 'storno' ? 'Stornorechnung' : 'Korrektur'} braucht Zahlungsbedingungen (BR-CO-25)`, ziel: 'rechnung' });
      }
    }
    if (row.art === 'korrektur' && row.bezug_id !== null) {
      const ursprung = holeRow(this.db, row.bezug_id);
      const bisher = (this.db.prepare(`SELECT COALESCE(SUM(brutto_cent), 0) AS s FROM rechnung WHERE art = 'korrektur' AND bezug_id = ? AND status = 'festgeschrieben' AND id <> ?`).get(ursprung.id, id) as { s: number }).s;
      if (s.bruttoCent > ursprung.brutto_cent - bisher) befunde.push({ feld: 'summe', text: `Die Korrektur übersteigt den noch korrigierbaren Betrag der Rechnung ${ursprung.nummer}`, ziel: 'rechnung' });
      // Je Satz: sonst bliebe die Steuer eines fremden oder schon ausgeschöpften Satzes unerklärt
      const rest = new Map(steuerZeilen(this.db, ursprung).map((z) => [z.satz, z.nettoCent]));
      const frueher = this.db.prepare(`SELECT * FROM rechnung WHERE art = 'korrektur' AND bezug_id = ? AND status = 'festgeschrieben' AND id <> ?`).all(ursprung.id, id) as RechnungRow[];
      for (const k of frueher) for (const z of steuerZeilen(this.db, k)) rest.set(z.satz, (rest.get(z.satz) ?? 0) - z.nettoCent);
      for (const z of s.steuer) {
        const frei = rest.get(z.satz);
        if (frei === undefined) befunde.push({ feld: 'summe', text: `Die Rechnung ${ursprung.nummer} enthält keine Positionen mit ${z.satz} % – eine Korrektur kann nur vorhandene Steuersätze mindern`, ziel: 'rechnung' });
        else if (z.nettoCent > frei) befunde.push({ feld: 'summe', text: `Die Korrektur übersteigt bei ${z.satz} % den noch korrigierbaren Nettobetrag der Rechnung ${ursprung.nummer} (${formatEuro(Math.max(frei, 0))})`, ziel: 'rechnung' });
      }
    }
    return { ...s, befunde, naechsteNummer: vorschauNummer(this.db, 'rechnung', jahr) };
  }

  korrekturEntwurf(id: number): RechnungDetail {
    const o = holeRow(this.db, id);
    if (o.status !== 'festgeschrieben' || (o.art !== 'rechnung' && o.art !== 'altposten')) throw new ValidierungsFehler('Korrigieren lassen sich nur festgeschriebene Rechnungen und Altposten');
    const neu = this.db.transaction(() => {
      const info = this.db
        .prepare(`INSERT INTO rechnung (art, bezug_id, status, kunde_id, betreff, rechnungsdatum, leistung_von, leistung_bis, preisart, format, kaeuferreferenz, projekt_id)
                  VALUES ('korrektur', ?, 'entwurf', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, o.kunde_id, `Rechnungskorrektur zu ${o.nummer}`, this.o.heute(), o.leistung_von, o.leistung_bis, o.preisart, o.format, o.kaeuferreferenz, o.projekt_id);
      return this.uebernehmePositionen(Number(info.lastInsertRowid), o);
    })();
    return this.hole(neu);
  }

  async stornieren(id: number, datum?: string): Promise<RechnungDetail> {
    const o = holeRow(this.db, id);
    if (o.status !== 'festgeschrieben' || o.art !== 'rechnung') throw new ValidierungsFehler('Stornieren lassen sich nur festgeschriebene Rechnungen, die noch nicht storniert sind');
    if (this.db.prepare('SELECT 1 FROM zahlung_zuordnung WHERE rechnung_id = ? LIMIT 1').get(id)) throw new ValidierungsFehler('Der Rechnung sind Zahlungen oder Korrekturen zugeordnet; erst Zuordnung lösen');
    pruefeNichtVorRechnung(o, datum ?? this.o.heute());
    const sid = this.db.transaction(() => {
      const info = this.db
        .prepare(`INSERT INTO rechnung (art, bezug_id, status, kunde_id, betreff, rechnungsdatum, leistung_von, leistung_bis, preisart, format, kaeuferreferenz, kopftext, projekt_id)
                  VALUES ('storno', ?, 'entwurf', ?, ?, ?, ?, ?, ?, ?, ?, '', ?)`)
        .run(id, o.kunde_id, `Stornorechnung zu ${o.nummer}`, datum ?? this.o.heute(), o.leistung_von, o.leistung_bis, o.preisart, o.format, o.kaeuferreferenz, o.projekt_id);
      return this.uebernehmePositionen(Number(info.lastInsertRowid), o);
    })();
    try {
      return await this.festschreiben(sid);
    } catch (e) {
      this.db.prepare(`DELETE FROM rechnung WHERE id = ? AND status = 'entwurf'`).run(sid);
      throw e;
    }
  }

  /** Kopiert Positionen und Summen der Ursprungsrechnung in den neuen Entwurf. */
  private uebernehmePositionen(neuId: number, ursprung: RechnungRow): number {
    this.db.prepare(`INSERT INTO rechnung_position (rechnung_id, pos, artikel_id, text, menge_milli, einheit, preis_cent, steuersatz, befreiungsgrund, erloeskonto, netto_cent)
                     SELECT ?, pos, artikel_id, text, menge_milli, einheit, preis_cent, steuersatz, befreiungsgrund, erloeskonto, netto_cent FROM rechnung_position WHERE rechnung_id = ?`).run(neuId, ursprung.id);
    this.db.prepare('UPDATE rechnung SET netto_cent = ?, steuer_cent = ?, brutto_cent = ? WHERE id = ?').run(ursprung.netto_cent, ursprung.steuer_cent, ursprung.brutto_cent, neuId);
    return neuId;
  }

  altpostenAnlegen(eingabe: unknown): RechnungDetail {
    const e = AltpostenEingabeSchema.parse(eingabe);
    leseKunde(this.db, e.kundeId);
    for (const s of e.saetze) pruefeErloeskonto(this.db, s.erloeskonto);
    if (this.db.prepare('SELECT 1 FROM rechnung WHERE nummer = ?').get(e.nummer)) throw new ValidierungsFehler(`Nummer ${e.nummer} ist bereits vergeben`);
    if (istKuenftigeRechnungsnummer(this.db, e.nummer, jahrVon(this.o.heute()))) throw new ValidierungsFehler(`Die Nummer ${e.nummer} würde der Rechnungskreis noch vergeben; unter Einstellungen → Rechnungen zuerst die letzte vergebene Nummer anheben`);
    const versteuerung = leseStammdaten(this.db).versteuerung;
    const steuer = e.saetze.map((s) => ({ satz: s.satz, nettoCent: s.nettoCent, steuerCent: s.steuerCent, befreiungsgrund: s.befreiungsgrund }));
    const netto = steuer.reduce((x, s) => x + s.nettoCent, 0);
    const st = steuer.reduce((x, s) => x + s.steuerCent, 0);
    if (e.buchen) this.o.jahre.pruefeSchreibzugriff(jahrVon(e.rechnungsdatum));
    const id = this.db.transaction(() => {
      const kunde = leseKunde(this.db, e.kundeId);
      // Das Standardprojekt des Kunden gilt nur, solange es aktiv ist.
      const projektId = this.aktivesProjekt(kunde.standardProjektId);
      const buchung = e.buchen
        ? this.o.buchungen.erstellen({
            art: 'manuell', datum: e.rechnungsdatum, belegnummer: e.nummer, text: `${kunde.name} · ${e.nummer} (Altposten)`.slice(0, 200),
            zeilen: forderungsZeilen({ positionen: e.saetze.map((s) => ({ erloeskonto: s.erloeskonto, steuersatz: s.satz, nettoCent: s.nettoCent })), steuer, bruttoCent: netto + st, versteuerung, gegen: false }),
          }, 'manuell', null, { rechnungsdienst: true })
        : null;
      const info = this.db
        .prepare(`INSERT INTO rechnung (art, nummer, status, kunde_id, betreff, rechnungsdatum, leistung_von, leistung_bis, faellig_am, preisart, format, netto_cent, steuer_cent, brutto_cent,
                  versteuerung, daten_json, buchung_id, altposten_gebucht, festgeschrieben_am, projekt_id) VALUES ('altposten', ?, 'festgeschrieben', ?, ?, ?, ?, ?, ?, 'netto', 'pdf', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(e.nummer, e.kundeId, e.betreff, e.rechnungsdatum, e.leistungVon, e.leistungBis, e.faelligAm, netto, st, netto + st, versteuerung, JSON.stringify({ steuer }),
          buchung?.id ?? null, e.buchen ? 1 : 0, new Date(this.o.jetzt()).toISOString(), projektId);
      if (buchung && projektId !== null) setzeProjekt(this.db, buchung.id, projektId, 'rechnung', { pruefeAktiv: false, jetzt: this.o.jetzt });
      const aid = Number(info.lastInsertRowid);
      const ins = this.db.prepare(`INSERT INTO rechnung_position (rechnung_id, pos, text, menge_milli, einheit, preis_cent, steuersatz, befreiungsgrund, erloeskonto, netto_cent) VALUES (?, ?, ?, 1000, 'C62', ?, ?, ?, ?, ?)`);
      e.saetze.forEach((s, i) => ins.run(aid, i + 1, `Altposten ${e.nummer}`, s.nettoCent, s.satz, s.befreiungsgrund, s.erloeskonto, s.nettoCent));
      return aid;
    })();
    return this.hole(id);
  }

  protected positionsEingaben(id: number): PositionEingabe[] {
    return (this.db.prepare('SELECT * FROM rechnung_position WHERE rechnung_id = ? ORDER BY pos').all(id) as PosRow[]).map(posEingabe);
  }

  /** Eingefrorener Inhalt für PDF und XML; Texte mit ersetzten Platzhaltern. */
  protected daten(id: number, nummer: string): Rechnungsdaten {
    const row = holeRow(this.db, id);
    const jahr = Number(row.rechnungsdatum.slice(0, 4));
    const st = leseStammdaten(this.db);
    const e = leseRechnungEinstellung(this.db, jahr);
    const k = leseKunde(this.db, row.kunde_id);
    const s = berechneRechnung(this.positionsEingaben(id), row.preisart);
    const tage = k.zahlungszielTage ?? e.zahlungszielTage;
    const faelligAm = plusTage(row.rechnungsdatum, tage);
    const bezug = row.bezug_id ? holeRow(this.db, row.bezug_id) : null;
    const platzhalter = { betrag: formatEuro(s.bruttoCent), faellig_am: datumDe(faelligAm), nummer, tage: String(tage), datum: datumDe(row.rechnungsdatum) };
    const standardZahlung = row.art === 'rechnung' ? e.textZahlung : ZAHLUNG_GUTSCHRIFT;
    return {
      art: row.art === 'altposten' ? 'rechnung' : row.art,
      nummer, bezugNummer: bezug?.nummer ?? null, bezugDatum: bezug?.rechnungsdatum ?? null,
      rechnungsdatum: row.rechnungsdatum, leistungVon: row.leistung_von, leistungBis: row.leistung_bis, faelligAm,
      betreff: row.betreff, kopftext: row.kopftext,
      fusstext: ersetzePlatzhalter(row.fusstext ?? (k.typ === 'privat' ? e.textFussPrivat : e.textFussUnternehmen), platzhalter),
      zahlungstext: ersetzePlatzhalter(row.zahlungstext ?? standardZahlung, platzhalter),
      preisart: row.preisart, format: row.format, kaeuferreferenz: row.kaeuferreferenz, versteuerung: bezug?.versteuerung ?? st.versteuerung,
      absender: {
        firma: st.firma, strasse: st.strasse, hausnummer: st.hausnummer, plz: st.plz, ort: st.ort, steuernummer: st.steuernummer, ustId: st.ustId,
        registergericht: st.registergericht, handelsregisternummer: st.handelsregisternummer, geschaeftsfuehrer: st.geschaeftsfuehrer,
        iban: e.iban, bic: e.bic, bank: e.bank, kontaktName: e.kontaktName, email: e.email, telefon: e.telefon, website: e.website,
      },
      kunde: { nummer: k.nummer, typ: k.typ, name: k.name, zusatz: k.zusatz, ansprechpartner: k.ansprechpartner, strasse: k.strasse, hausnummer: k.hausnummer, plz: k.plz, ort: k.ort, email: k.email, ustId: k.ustId },
      positionen: s.positionen, steuer: s.steuer, nettoCent: s.nettoCent, steuerCent: s.steuerCent, bruttoCent: s.bruttoCent,
    };
  }

  async vorschau(id: number): Promise<Buffer> {
    const row = holeRow(this.db, id);
    if (row.status !== 'entwurf') throw new ValidierungsFehler('Vorschau nur für Entwürfe; festgeschriebene Rechnungen herunterladen');
    return rechnungPdf(this.daten(id, 'ENTWURF'), { erstellt: new Date(this.o.jetzt()), entwurf: true, logo: leseLogo(this.db) });
  }

  private warteschlange: Promise<unknown> = Promise.resolve();

  /** Serialisiert: Nummer, Dateien und Buchung entstehen ohne Lücke und ohne doppelte Nummer. */
  festschreiben(id: number): Promise<RechnungDetail> {
    const lauf = this.warteschlange.then(() => this.festschreibenIntern(id));
    this.warteschlange = lauf.catch(() => undefined);
    return lauf;
  }

  protected async festschreibenIntern(id: number): Promise<RechnungDetail> {
    const row = holeRow(this.db, id);
    if (row.status !== 'entwurf') throw new ValidierungsFehler('Die Rechnung ist bereits festgeschrieben');
    const b = this.berechne(id);
    if (b.befunde.length > 0) throw new ValidierungsFehler('Pflichtangaben fehlen', { befunde: b.befunde });
    const jahr = jahrVon(row.rechnungsdatum);
    this.o.jahre.pruefeSchreibzugriff(jahr);
    const nummer = b.naechsteNummer;
    this.pruefeNummerFrei(nummer);
    const daten = this.daten(id, nummer);
    const stand = this.entwurfsStand(id);
    const dateien = await this.erzeugeDateien(daten);
    const abgelegt: { sha256: string; mime: BelegMime; groesseBytes: number; dateiname: string; rolle: 'rechnung' | 'sichtkopie' }[] = [];
    try {
      for (const d of dateien) abgelegt.push({ ...this.o.belege.ablegen(d.daten), groesseBytes: d.daten.length, dateiname: d.name, rolle: d.rolle });
      this.db.transaction(() => {
        if (this.entwurfsStand(id) !== stand) throw new KonfliktFehler('Der Entwurf wurde während des Festschreibens geändert; bitte erneut festschreiben');
        if (vorschauNummer(this.db, 'rechnung', jahr) !== nummer) throw new KonfliktFehler('Die Nummer wurde inzwischen vergeben; bitte erneut festschreiben');
        this.pruefeNummerFrei(nummer);
        vergebeNummer(this.db, 'rechnung', jahr);
        const buchung = this.o.buchungen.erstellen({
          art: 'manuell', datum: row.rechnungsdatum, belegnummer: nummer, text: `${daten.kunde.name} · ${nummer}`.slice(0, 200),
          zeilen: forderungsZeilen({ positionen: daten.positionen, steuer: daten.steuer, bruttoCent: daten.bruttoCent, versteuerung: daten.versteuerung, gegen: row.art !== 'rechnung' }),
        }, 'manuell', null, { rechnungsdienst: true });
        for (const a of abgelegt) this.o.belege.verknuepfen(buchung.id, a);
        const projektId = holeRow(this.db, id).projekt_id;
        if (projektId !== null) setzeProjekt(this.db, buchung.id, projektId, 'rechnung', { pruefeAktiv: false, jetzt: this.o.jetzt });
        this.db
          .prepare(`UPDATE rechnung SET nummer = ?, status = 'festgeschrieben', faellig_am = ?, versteuerung = ?, daten_json = ?, buchung_id = ?, datei_sha256 = ?, sichtkopie_sha256 = ?,
                    fusstext = ?, zahlungstext = ?, festgeschrieben_am = ?, geaendert_am = ? WHERE id = ?`)
          .run(nummer, daten.faelligAm, daten.versteuerung, JSON.stringify(daten), buchung.id, abgelegt.find((a) => a.rolle === 'rechnung')!.sha256,
            abgelegt.find((a) => a.rolle === 'sichtkopie')?.sha256 ?? null, daten.fusstext, daten.zahlungstext, new Date(this.o.jetzt()).toISOString(), new Date(this.o.jetzt()).toISOString(), id);
        this.nachFestschreiben(holeRow(this.db, id));
      })();
    } catch (e) {
      try { this.o.belege.verwaisteLoeschen(); } catch { /* Aufräumen ist best effort */ }
      throw e;
    }
    return this.hole(id);
  }

  /** Ein Altposten kann eine Nummer tragen, die der Kreis erst später vergibt. */
  private pruefeNummerFrei(nummer: string): void {
    if (this.db.prepare('SELECT 1 FROM rechnung WHERE nummer = ?').get(nummer)) {
      throw new KonfliktFehler(`Die Nummer ${nummer} ist bereits vergeben (Altposten); unter Einstellungen → Rechnungen die letzte vergebene Nummer anheben`);
    }
  }

  /** Inhalt des Entwurfs (Kopf, Status und Positionen) als Fingerabdruck; erkennt Änderungen während der Dateierzeugung auch bei gleichem Zeitstempel. */
  private entwurfsStand(id: number): string {
    return JSON.stringify([
      this.db.prepare('SELECT * FROM rechnung WHERE id = ?').get(id) ?? null,
      this.db.prepare('SELECT * FROM rechnung_position WHERE rechnung_id = ? ORDER BY pos').all(id),
    ]);
  }

  /** Wird in der Transaktion nach dem Festschreiben aufgerufen: Korrektur und Storno werden mit der Ursprungsrechnung verrechnet. */
  protected nachFestschreiben(row: RechnungRow): void {
    if (row.art !== 'korrektur' && row.art !== 'storno') return;
    const ursprung = holeRow(this.db, row.bezug_id!);
    if (ursprung.status !== 'festgeschrieben') throw new ValidierungsFehler('Die Ursprungsrechnung wurde inzwischen storniert');
    if (row.art === 'storno') {
      if (this.db.prepare('SELECT 1 FROM zahlung_zuordnung WHERE rechnung_id = ? LIMIT 1').get(ursprung.id)) throw new ValidierungsFehler('Der Rechnung wurden inzwischen Zahlungen oder Korrekturen zugeordnet; erst Zuordnung lösen');
      verrechne(this.db, ursprung, row, ursprung.brutto_cent, row.rechnungsdatum);
      this.db.prepare(`UPDATE rechnung SET status = 'storniert', geaendert_am = ? WHERE id = ?`).run(new Date(this.o.jetzt()).toISOString(), ursprung.id);
      return;
    }
    const betrag = Math.min(row.brutto_cent, Math.max(offenCent(this.db, ursprung), 0));
    if (betrag > 0) verrechne(this.db, ursprung, row, betrag, row.rechnungsdatum);
  }

  protected async erzeugeDateien(d: Rechnungsdaten): Promise<{ daten: Buffer; name: string; rolle: 'rechnung' | 'sichtkopie' }[]> {
    const erstellt = new Date(this.o.jetzt());
    const logo = leseLogo(this.db);
    const titel = d.art === 'rechnung' ? 'Rechnung' : d.art === 'korrektur' ? 'Rechnungskorrektur' : 'Stornorechnung';
    const basis = `${titel}_${d.nummer}_${d.kunde.name.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '')}_${d.rechnungsdatum}`;
    if (d.format === 'xrechnung') {
      return [
        { daten: Buffer.from(erzeugeCii(d), 'utf8'), name: `${basis}.xml`, rolle: 'rechnung' },
        { daten: await rechnungPdf(d, { erstellt, logo, sichtkopie: true }), name: `${basis}_Sichtkopie.pdf`, rolle: 'sichtkopie' },
      ];
    }
    const xml = d.format === 'zugferd' ? erzeugeCii(d) : null;
    return [{ daten: await rechnungPdf(d, { erstellt, logo, xml }), name: `${basis}.pdf`, rolle: 'rechnung' }];
  }

  async mahnungDatei(mahnungId: number): Promise<{ daten: Buffer; dateiname: string }> {
    const m = this.db.prepare('SELECT * FROM mahnung WHERE id = ?').get(mahnungId) as { rechnung_id: number; stufe: 1 | 2 | 3; datum: string; frist: string; offen_cent: number; text: string } | undefined;
    if (!m) throw new NichtGefundenFehler(`Mahnung ${mahnungId}`);
    const row = holeRow(this.db, m.rechnung_id);
    // Altposten haben keinen eingefrorenen Inhalt; Kopf und Beträge kommen aus der Zeile.
    const d = row.daten_json && row.art !== 'altposten'
      ? (JSON.parse(row.daten_json) as Rechnungsdaten)
      : { ...this.daten(row.id, row.nummer!), bruttoCent: row.brutto_cent, faelligAm: row.faellig_am! };
    const daten = await mahnungPdf(d, { stufe: m.stufe, datum: m.datum, frist: m.frist, offenCent: m.offen_cent, text: m.text }, { erstellt: new Date(this.o.jetzt()), logo: leseLogo(this.db) });
    return { daten, dateiname: `Mahnung_${m.stufe}_${row.nummer}_${m.datum}.pdf` };
  }

  datei(id: number, rolle: 'rechnung' | 'sichtkopie'): { daten: Buffer; mime: BelegMime; dateiname: string } {
    const row = holeRow(this.db, id);
    const sha = rolle === 'rechnung' ? row.datei_sha256 : row.sichtkopie_sha256;
    if (!sha) throw new NichtGefundenFehler(rolle === 'rechnung' ? 'Rechnungsdatei' : 'Sichtkopie');
    const d = this.o.belege.datei(sha);
    const daten = readFileSync(d.pfad);
    if (createHash('sha256').update(daten).digest('hex') !== sha) {
      throw new AppFehler('BELEG_HASH', 'Die gespeicherte Rechnungsdatei wurde verändert und wird nicht ausgeliefert; Datensicherung einspielen', 409);
    }
    return { daten, mime: d.mime, dateiname: d.dateiname };
  }

  protected pruefeIstEntwurf(id: number): void {
    if (holeRow(this.db, id).status !== 'entwurf') throw new ValidierungsFehler('Festgeschriebene Rechnungen lassen sich nicht ändern; Rechnungskorrektur oder Storno verwenden');
  }

  private pruefeEntwurf(eingabe: unknown): RechnungEntwurf {
    const e = RechnungEntwurfSchema.parse(eingabe);
    const kunde = leseKunde(this.db, e.kundeId);
    if (!kunde.aktiv) throw new ValidierungsFehler(`Kunde ${kunde.nummer} ist inaktiv`);
    for (const p of e.positionen) {
      pruefeErloeskonto(this.db, p.erloeskonto);
      if (p.artikelId !== null && !this.db.prepare('SELECT 1 FROM artikel WHERE id = ?').get(p.artikelId)) throw new NichtGefundenFehler(`Artikel ${p.artikelId}`);
    }
    return e;
  }

  /** Das Projekt, sofern es existiert und aktiv ist, sonst null (Standardprojekt des Kunden). */
  private aktivesProjekt(id: number | null | undefined): number | null {
    return id != null && this.db.prepare(`SELECT 1 FROM projekt WHERE id = ? AND status = 'aktiv'`).get(id) ? id : null;
  }

  /** Schreibt Kopf und Positionen; Format und Käuferreferenz kommen ohne Angabe vom Kunden. */
  protected schreibeEntwurf(id: number, e: RechnungEntwurf, istNeu: boolean): void {
    const kunde = leseKunde(this.db, e.kundeId);
    const bisher = (this.db.prepare('SELECT projekt_id FROM rechnung WHERE id = ?').get(id) as { projekt_id: number | null }).projekt_id;
    if (e.projektId !== undefined) pruefeProjektWaehlbar(this.db, e.projektId, bisher);
    // Weggelassen: beim neuen Entwurf das Standardprojekt des Kunden, sonst bleibt das bisherige Projekt (auch allgemein).
    const projektId = e.projektId !== undefined ? e.projektId : istNeu ? this.aktivesProjekt(kunde.standardProjektId) : bisher;
    const format = kunde.typ === 'privat' ? 'pdf' : (e.format ?? kunde.format);
    const kaeuferreferenz = e.kaeuferreferenz ?? (kunde.kaeuferreferenz === '' ? null : kunde.kaeuferreferenz);
    const s = berechneRechnung(e.positionen, e.preisart);
    this.db
      .prepare(`UPDATE rechnung SET kunde_id = ?, betreff = ?, rechnungsdatum = ?, leistung_von = ?, leistung_bis = ?, preisart = ?, format = ?, kaeuferreferenz = ?,
                kopftext = ?, fusstext = ?, zahlungstext = ?, netto_cent = ?, steuer_cent = ?, brutto_cent = ?, projekt_id = ?, geaendert_am = ? WHERE id = ?`)
      .run(e.kundeId, e.betreff, e.rechnungsdatum, e.leistungVon, e.leistungBis, e.preisart, format, kaeuferreferenz, e.kopftext, e.fusstext, e.zahlungstext,
        s.nettoCent, s.steuerCent, s.bruttoCent, projektId, new Date(this.o.jetzt()).toISOString(), id);
    this.db.prepare('DELETE FROM rechnung_position WHERE rechnung_id = ?').run(id);
    const ins = this.db.prepare('INSERT INTO rechnung_position (rechnung_id, pos, artikel_id, text, menge_milli, einheit, preis_cent, steuersatz, befreiungsgrund, erloeskonto, netto_cent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const p of s.positionen) ins.run(id, p.pos, p.artikelId, p.text, p.mengeMilli, p.einheit, p.preisCent, p.steuersatz, p.befreiungsgrund, p.erloeskonto, p.nettoCent);
  }
}
