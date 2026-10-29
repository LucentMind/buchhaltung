import { berechneRechnung, ersetzePlatzhalter, formatEuro, pruefePflichtangaben, RechnungEntwurfSchema, type PositionEingabe, type RechnungBerechnung, type RechnungDetail, type RechnungEntwurf, type RechnungKopf, type Rechnungsdaten } from '@buchhaltung/shared';
import type { Db } from '../../db/connect';
import { NichtGefundenFehler, ValidierungsFehler } from '../../fehler';
import { datumDe } from '../../export/csv';
import { rechnungPdf } from '../../export/rechnungPdf';
import type { Belege } from '../belege';
import type { Buchungen } from '../buchungen';
import type { Geschaeftsjahre } from '../geschaeftsjahre';
import { leseStammdaten } from '../stammdaten';
import { pruefeErloeskonto } from './artikel';
import { leseLogo, leseRechnungEinstellung, vorschauNummer } from './einstellung';
import { leseKunde } from './kunden';
import { detail, holeRow, liste, posEingabe, type PosRow, type RechnungFilter } from './lesen';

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
