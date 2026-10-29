import { berechneRechnung, ersetzePlatzhalter, formatEuro, jahrVon, pruefePflichtangaben, RechnungEntwurfSchema, type BelegMime, type PositionEingabe, type RechnungBerechnung, type RechnungDetail, type RechnungEntwurf, type RechnungKopf, type Rechnungsdaten } from '@buchhaltung/shared';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Db } from '../../db/connect';
import { AppFehler, KonfliktFehler, NichtGefundenFehler, ValidierungsFehler } from '../../fehler';
import { erzeugeCii } from '../../export/cii';
import { datumDe } from '../../export/csv';
import { rechnungPdf } from '../../export/rechnungPdf';
import type { Belege } from '../belege';
import type { Buchungen } from '../buchungen';
import type { Geschaeftsjahre } from '../geschaeftsjahre';
import { leseStammdaten } from '../stammdaten';
import { pruefeErloeskonto } from './artikel';
import { forderungsZeilen } from './buchungszeilen';
import { leseLogo, leseRechnungEinstellung, vergebeNummer, vorschauNummer } from './einstellung';
import { leseKunde } from './kunden';
import { detail, holeRow, liste, posEingabe, type PosRow, type RechnungFilter, type RechnungRow } from './lesen';

export interface RechnungenOptionen {
  db: Db;
  jahre: Geschaeftsjahre;
  buchungen: Buchungen;
  belege: Belege;
  heute: () => string;
  jetzt: () => number;
}

export function plusTage(iso: string, tage: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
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
      this.schreibeEntwurf(neu, e);
      return neu;
    })();
    return this.hole(id);
  }

  entwurfErsetzen(id: number, eingabe: unknown): RechnungDetail {
    this.pruefeIstEntwurf(id);
    const e = this.pruefeEntwurf(eingabe);
    this.db.transaction(() => this.schreibeEntwurf(id, e))();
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
    return { ...s, befunde, naechsteNummer: vorschauNummer(this.db, 'rechnung', jahr) };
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
    const standardZahlung = row.art === 'rechnung' ? e.textZahlung : 'Der Betrag wird mit offenen Beträgen verrechnet oder Ihnen erstattet.';
    return {
      art: row.art === 'altposten' ? 'rechnung' : row.art,
      nummer, bezugNummer: bezug?.nummer ?? null, bezugDatum: bezug?.rechnungsdatum ?? null,
      rechnungsdatum: row.rechnungsdatum, leistungVon: row.leistung_von, leistungBis: row.leistung_bis, faelligAm,
      betreff: row.betreff, kopftext: row.kopftext,
      fusstext: ersetzePlatzhalter(row.fusstext ?? (k.typ === 'privat' ? e.textFussPrivat : e.textFussUnternehmen), platzhalter),
      zahlungstext: ersetzePlatzhalter(row.zahlungstext ?? standardZahlung, platzhalter),
      preisart: row.preisart, format: row.format, kaeuferreferenz: row.kaeuferreferenz, versteuerung: st.versteuerung,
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
    const daten = this.daten(id, nummer);
    const stand = this.entwurfsStand(id);
    const dateien = await this.erzeugeDateien(daten);
    const abgelegt: { sha256: string; mime: BelegMime; groesseBytes: number; dateiname: string; rolle: 'rechnung' | 'sichtkopie' }[] = [];
    try {
      for (const d of dateien) abgelegt.push({ ...this.o.belege.ablegen(d.daten), groesseBytes: d.daten.length, dateiname: d.name, rolle: d.rolle });
      this.db.transaction(() => {
        if (this.entwurfsStand(id) !== stand) throw new KonfliktFehler('Der Entwurf wurde während des Festschreibens geändert; bitte erneut festschreiben');
        if (vorschauNummer(this.db, 'rechnung', jahr) !== nummer) throw new KonfliktFehler('Die Nummer wurde inzwischen vergeben; bitte erneut festschreiben');
        vergebeNummer(this.db, 'rechnung', jahr);
        const buchung = this.o.buchungen.erstellen({
          art: 'manuell', datum: row.rechnungsdatum, belegnummer: nummer, text: `${daten.kunde.name} · ${nummer}`.slice(0, 200),
          zeilen: forderungsZeilen({ positionen: daten.positionen, steuer: daten.steuer, bruttoCent: daten.bruttoCent, versteuerung: daten.versteuerung, gegen: row.art !== 'rechnung' }),
        });
        for (const a of abgelegt) this.o.belege.verknuepfen(buchung.id, a);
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

  /** Inhalt des Entwurfs (Kopf, Status und Positionen) als Fingerabdruck; erkennt Änderungen während der Dateierzeugung auch bei gleichem Zeitstempel. */
  private entwurfsStand(id: number): string {
    return JSON.stringify([
      this.db.prepare('SELECT * FROM rechnung WHERE id = ?').get(id) ?? null,
      this.db.prepare('SELECT * FROM rechnung_position WHERE rechnung_id = ? ORDER BY pos').all(id),
    ]);
  }

  /** Wird in der Transaktion nach dem Festschreiben aufgerufen; Korrektur und Storno verrechnen hier (Task 12). */
  protected nachFestschreiben(_row: RechnungRow): void {}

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

  /** Schreibt Kopf und Positionen; Format und Käuferreferenz kommen ohne Angabe vom Kunden. */
  protected schreibeEntwurf(id: number, e: RechnungEntwurf): void {
    const kunde = leseKunde(this.db, e.kundeId);
    const format = kunde.typ === 'privat' ? 'pdf' : (e.format ?? kunde.format);
    const kaeuferreferenz = e.kaeuferreferenz ?? (kunde.kaeuferreferenz === '' ? null : kunde.kaeuferreferenz);
    const s = berechneRechnung(e.positionen, e.preisart);
    this.db
      .prepare(`UPDATE rechnung SET kunde_id = ?, betreff = ?, rechnungsdatum = ?, leistung_von = ?, leistung_bis = ?, preisart = ?, format = ?, kaeuferreferenz = ?,
                kopftext = ?, fusstext = ?, zahlungstext = ?, netto_cent = ?, steuer_cent = ?, brutto_cent = ?, geaendert_am = ? WHERE id = ?`)
      .run(e.kundeId, e.betreff, e.rechnungsdatum, e.leistungVon, e.leistungBis, e.preisart, format, kaeuferreferenz, e.kopftext, e.fusstext, e.zahlungstext,
        s.nettoCent, s.steuerCent, s.bruttoCent, new Date(this.o.jetzt()).toISOString(), id);
    this.db.prepare('DELETE FROM rechnung_position WHERE rechnung_id = ?').run(id);
    const ins = this.db.prepare('INSERT INTO rechnung_position (rechnung_id, pos, artikel_id, text, menge_milli, einheit, preis_cent, steuersatz, befreiungsgrund, erloeskonto, netto_cent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const p of s.positionen) ins.run(id, p.pos, p.artikelId, p.text, p.mengeMilli, p.einheit, p.preisCent, p.steuersatz, p.befreiungsgrund, p.erloeskonto, p.nettoCent);
  }
}
