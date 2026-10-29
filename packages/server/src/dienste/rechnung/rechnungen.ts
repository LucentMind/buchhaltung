import { berechneRechnung, pruefePflichtangaben, RechnungEntwurfSchema, type PositionEingabe, type RechnungBerechnung, type RechnungDetail, type RechnungEntwurf, type RechnungKopf } from '@buchhaltung/shared';
import type { Db } from '../../db/connect';
import { NichtGefundenFehler, ValidierungsFehler } from '../../fehler';
import type { Belege } from '../belege';
import type { Buchungen } from '../buchungen';
import type { Geschaeftsjahre } from '../geschaeftsjahre';
import { leseStammdaten } from '../stammdaten';
import { pruefeErloeskonto } from './artikel';
import { leseRechnungEinstellung, vorschauNummer } from './einstellung';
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
