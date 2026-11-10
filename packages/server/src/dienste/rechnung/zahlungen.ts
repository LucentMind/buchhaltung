import { verteileZahlung, type AnteilJeSatz, type AusbuchenEingabe, type Cent, type VerrechnenEingabe } from '@buchhaltung/shared';
import type { Db } from '../../db/connect';
import { ValidierungsFehler } from '../../fehler';
import type { Buchungen } from '../buchungen';
import { kontoAnlegen } from '../konten';
import { hatGuvZeile, setzeProjekt } from '../projektZuordnung';
import { ausbuchungsZeilen, umbuchungsZeilen, zahlungsZeilen } from './buchungszeilen';
import { leseRechnungEinstellung } from './einstellung';
import { holeRow, offenCent, offenJeSatz, pruefeNichtVorRechnung, steuerZeilen, type RechnungRow } from './lesen';

export interface ZahlungsTeil { rechnungId: number; betragCent: Cent }

const summiere = (listen: AnteilJeSatz[][]): AnteilJeSatz[] => {
  const je = new Map<number, AnteilJeSatz>();
  for (const a of listen.flat()) {
    const x = je.get(a.satz) ?? { satz: a.satz, nettoCent: 0, steuerCent: 0 };
    je.set(a.satz, { satz: a.satz, nettoCent: x.nettoCent + a.nettoCent, steuerCent: x.steuerCent + a.steuerCent });
  }
  return [...je.values()];
};
const negiert = (a: AnteilJeSatz[]): AnteilJeSatz[] => a.map((x) => ({ satz: x.satz, nettoCent: -x.nettoCent, steuerCent: -x.steuerCent }));

interface ZuordnungRow { id: number; buchung_id: number | null; rechnung_id: number | null; kunde_id: number; art: string; betrag_cent: number; netto_json: string; buchung_eigen: 0 | 1; umbuchung_id: number | null }

export class Zahlungen {
  constructor(
    private readonly db: Db,
    private readonly buchungen: Buchungen,
    private readonly heute: () => string,
  ) {}

  private pruefeTeil(row: RechnungRow, betragCent: Cent): AnteilJeSatz[] {
    if (row.status === 'entwurf') throw new ValidierungsFehler('Entwürfe können nicht bezahlt werden');
    const offen = offenCent(this.db, row);
    if (betragCent === 0 || Math.sign(betragCent) !== Math.sign(offen) || Math.abs(betragCent) > Math.abs(offen)) {
      throw new ValidierungsFehler(`Betrag passt nicht zum offenen Betrag der Rechnung ${row.nummer}`);
    }
    return verteileZahlung(steuerZeilen(this.db, row), offenJeSatz(this.db, row), betragCent);
  }

  guthaben(kundeId: number): Cent {
    return -(this.db.prepare(`SELECT COALESCE(SUM(betrag_cent), 0) AS s FROM zahlung_zuordnung WHERE kunde_id = ? AND art = 'guthaben'`).get(kundeId) as { s: number }).s;
  }

  zahlungBuchen(p: { kundeId: number; finanzkonto: string; datum: string; betragCent: Cent; text: string; notiz?: string; herkunft: 'manuell' | 'bankimport'; teile: ZahlungsTeil[] }): number {
    return this.db.transaction(() => {
      const teile = p.teile.map((t) => {
        const row = holeRow(this.db, t.rechnungId);
        if (row.kunde_id !== p.kundeId) throw new ValidierungsFehler(`Rechnung ${row.nummer} gehört zu einem anderen Kunden`);
        pruefeNichtVorRechnung(row, p.datum);
        return { row, betragCent: t.betragCent, anteile: this.pruefeTeil(row, t.betragCent) };
      });
      const rest = p.betragCent - teile.reduce((s, t) => s + t.betragCent, 0);
      if (rest < 0 && this.guthaben(p.kundeId) < -rest) throw new ValidierungsFehler('Der Betrag übersteigt das Guthaben des Kunden');
      if (rest !== 0 && Math.sign(rest) !== Math.sign(p.betragCent)) throw new ValidierungsFehler('Die Zuordnungen übersteigen den Zahlbetrag');
      const ist = summiere(teile.filter((t) => t.row.versteuerung === 'ist').map((t) => t.anteile));
      const buchung = this.buchungen.erstellen(
        { art: 'manuell', datum: p.datum, text: p.text.slice(0, 200), ...(p.notiz ? { notiz: p.notiz } : {}), zeilen: zahlungsZeilen({ finanzkonto: p.finanzkonto, betragCent: p.betragCent, umbuchung: ist.length > 0 ? ist : null }) },
        p.herkunft,
      );
      const ins = this.db.prepare(`INSERT INTO zahlung_zuordnung (buchung_id, rechnung_id, kunde_id, art, datum, betrag_cent, netto_json) VALUES (?, ?, ?, ?, ?, ?, ?)`);
      for (const t of teile) ins.run(buchung.id, t.row.id, p.kundeId, 'zahlung', p.datum, t.betragCent, JSON.stringify(t.anteile));
      if (rest !== 0) ins.run(buchung.id, null, p.kundeId, 'guthaben', p.datum, -rest, '[]');
      return buchung.id;
    })();
  }

  erfassen(rechnungId: number, e: { finanzkonto: string; datum: string; betragCent: Cent }): number {
    const row = holeRow(this.db, rechnungId);
    const offen = offenCent(this.db, row);
    if (offen === 0) throw new ValidierungsFehler(`Rechnung ${row.nummer} ist nicht offen`);
    const vorzeichen = Math.sign(offen);
    const teil = vorzeichen * Math.min(e.betragCent, Math.abs(offen));
    const text = vorzeichen > 0 ? `Zahlung ${row.kunde_name} · ${row.nummer}` : `Erstattung ${row.kunde_name} · ${row.nummer}`;
    return this.zahlungBuchen({ kundeId: row.kunde_id, finanzkonto: e.finanzkonto, datum: e.datum, betragCent: vorzeichen * e.betragCent, text, herkunft: 'manuell', teile: [{ rechnungId, betragCent: teil }] });
  }

  /** Nur echte fremde Zahlungseingänge: keine Buchung des Rechnungsdienstes, kein Storno, nicht storniert. */
  private pruefeFremdenZahlungseingang(id: number, belegnummer: string, stornoFuerId: number | null): void {
    const hat = (sql: string) => this.db.prepare(sql).get(id) !== undefined;
    if (hat('SELECT 1 FROM zahlung_zuordnung WHERE buchung_id = ? AND buchung_eigen = 1')) throw new ValidierungsFehler(`Buchung ${belegnummer} wurde vom Rechnungsdienst als Zahlung gebucht und lässt sich nicht zuordnen`);
    if (hat('SELECT 1 FROM rechnung WHERE buchung_id = ?')) throw new ValidierungsFehler(`Buchung ${belegnummer} ist die Forderungsbuchung einer Rechnung und lässt sich nicht zuordnen`);
    if (hat('SELECT 1 FROM zahlung_zuordnung WHERE umbuchung_id = ?')) throw new ValidierungsFehler(`Buchung ${belegnummer} ist eine Umbuchung des Rechnungsdienstes und lässt sich nicht zuordnen`);
    if (stornoFuerId !== null) throw new ValidierungsFehler(`Buchung ${belegnummer} ist eine Stornobuchung und lässt sich nicht zuordnen`);
    if (hat('SELECT 1 FROM buchung WHERE storno_fuer_id = ?')) throw new ValidierungsFehler(`Buchung ${belegnummer} ist storniert und lässt sich nicht zuordnen`);
  }

  /** Ordnet eine vorhandene Buchung mit Haben auf 1400 zu; sie bleibt unverändert, die Ist-Umbuchung wird eigene Buchung. */
  zuordnen(rechnungId: number, e: { buchungId: number; betragCent: Cent }): void {
    this.db.transaction(() => {
      const row = holeRow(this.db, rechnungId);
      const b = this.buchungen.hole(e.buchungId);
      this.pruefeFremdenZahlungseingang(b.id, b.belegnummer, b.stornoFuerId);
      pruefeNichtVorRechnung(row, b.datum);
      const haben1400 = b.zeilen.filter((z) => z.konto === '1400').reduce((s, z) => s + (z.seite === 'haben' ? z.betragCent : -z.betragCent), 0);
      const vergeben = (this.db.prepare(`SELECT COALESCE(SUM(betrag_cent), 0) AS s FROM zahlung_zuordnung WHERE buchung_id = ? AND art IN ('zahlung', 'zahlung_storno')`).get(e.buchungId) as { s: number }).s;
      if (e.betragCent > haben1400 - vergeben) throw new ValidierungsFehler(`Buchung ${b.belegnummer} hat nur ${haben1400 - vergeben} Cent auf 1400 frei`);
      const anteile = this.pruefeTeil(row, e.betragCent);
      const umbuchung = row.versteuerung === 'ist' && umbuchungsZeilen(anteile).length > 0
        ? this.buchungen.erstellen({ art: 'manuell', datum: b.datum, text: `Ist-Umbuchung USt · ${row.nummer}`, zeilen: umbuchungsZeilen(anteile) })
        : null;
      this.db.prepare(`INSERT INTO zahlung_zuordnung (buchung_id, rechnung_id, kunde_id, art, datum, betrag_cent, netto_json, buchung_eigen, umbuchung_id) VALUES (?, ?, ?, 'zahlung', ?, ?, ?, 0, ?)`)
        .run(b.id, row.id, row.kunde_id, b.datum, e.betragCent, JSON.stringify(anteile), umbuchung?.id ?? null);
    })();
  }

  loesen(zuordnungId: number, datum?: string): void {
    this.db.transaction(() => {
      const z = this.db.prepare('SELECT * FROM zahlung_zuordnung WHERE id = ?').get(zuordnungId) as ZuordnungRow | undefined;
      if (!z || z.art !== 'zahlung') throw new ValidierungsFehler('Nur Zahlungen lassen sich lösen');
      if (this.db.prepare('SELECT 1 FROM zahlung_zuordnung WHERE storno_fuer_zuordnung_id = ?').get(z.id)) throw new ValidierungsFehler('Die Zahlung ist bereits gelöst');
      const tag = datum ?? this.heute();
      const ins = this.db.prepare(`INSERT INTO zahlung_zuordnung (buchung_id, rechnung_id, kunde_id, art, datum, betrag_cent, netto_json, buchung_eigen, umbuchung_id, storno_fuer_zuordnung_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      if (z.buchung_eigen === 1) {
        const alle = this.db.prepare('SELECT * FROM zahlung_zuordnung WHERE buchung_id = ?').all(z.buchung_id) as ZuordnungRow[];
        const guthaben = alle.filter((x) => x.art === 'guthaben').reduce((s, x) => s - x.betrag_cent, 0);
        if (guthaben > 0 && this.guthaben(z.kunde_id) < guthaben) throw new ValidierungsFehler('Das Guthaben aus dieser Zahlung ist bereits verrechnet; die Zahlung lässt sich nicht mehr lösen');
        const storno = this.buchungen.stornieren(z.buchung_id!, tag, 'Zuordnung gelöst', { rechnungsdienst: true });
        for (const x of alle) ins.run(storno.id, x.rechnung_id, x.kunde_id, x.art === 'guthaben' ? 'guthaben' : 'zahlung_storno', storno.datum, -x.betrag_cent, JSON.stringify(negiert(JSON.parse(x.netto_json) as AnteilJeSatz[])), 1, null, x.id);
      } else {
        const umbuchungStorno = z.umbuchung_id ? this.buchungen.stornieren(z.umbuchung_id, tag, 'Zuordnung gelöst', { rechnungsdienst: true }) : null;
        ins.run(z.buchung_id, z.rechnung_id, z.kunde_id, 'zahlung_storno', umbuchungStorno?.datum ?? tag, -z.betrag_cent, JSON.stringify(negiert(JSON.parse(z.netto_json) as AnteilJeSatz[])), 0, umbuchungStorno?.id ?? null, z.id);
      }
    })();
  }

  ausbuchen(rechnungId: number, e: AusbuchenEingabe): void {
    this.db.transaction(() => {
      const row = holeRow(this.db, rechnungId);
      const offen = offenCent(this.db, row);
      if (offen <= 0) throw new ValidierungsFehler(`Rechnung ${row.nummer} hat keinen offenen Betrag`);
      pruefeNichtVorRechnung(row, e.datum);
      const grenze = leseRechnungEinstellung(this.db, Number(e.datum.slice(0, 4))).bagatellCent;
      if (e.art === 'rest' && offen > grenze) throw new ValidierungsFehler(`Der Rest von ${offen} Cent liegt über der Bagatellgrenze; als Forderungsverlust ausbuchen`);
      const anteile = offenJeSatz(this.db, row);
      if (anteile.some((a) => a.satz === 0 && a.nettoCent !== 0) && !this.db.prepare(`SELECT 1 FROM konto WHERE nummer = '2400'`).get()) {
        kontoAnlegen(this.db, { nummer: '2400', name: 'Forderungsverluste (übliche Höhe)', typ: 'aufwand', taxonomiePosition: null, aktiv: true });
      }
      const b = this.buchungen.erstellen({
        art: 'manuell', datum: e.datum, text: `${e.art === 'rest' ? 'Restbetrag ausgebucht' : 'Forderungsverlust'} · ${row.nummer}`, ...(e.begruendung ? { notiz: e.begruendung } : {}),
        zeilen: ausbuchungsZeilen({ anteile, versteuerung: row.versteuerung ?? 'soll' }),
      });
      // Forderungsverlust und Rest landen auf Erfolgskonten: Projekt der Rechnung übernehmen.
      if (row.projekt_id !== null && hatGuvZeile(this.db, b.id)) setzeProjekt(this.db, b.id, row.projekt_id, 'rechnung', { pruefeAktiv: false });
      this.db.prepare(`INSERT INTO zahlung_zuordnung (buchung_id, rechnung_id, kunde_id, art, datum, betrag_cent, netto_json) VALUES (?, ?, ?, 'ausbuchung', ?, ?, ?)`)
        .run(b.id, row.id, row.kunde_id, e.datum, offen, JSON.stringify(anteile));
    })();
  }

  verrechnen(kundeId: number, e: VerrechnenEingabe): void {
    this.db.transaction(() => {
      if (this.guthaben(kundeId) < e.betragCent) throw new ValidierungsFehler('Das Guthaben reicht nicht');
      const row = holeRow(this.db, e.rechnungId);
      if (row.kunde_id !== kundeId) throw new ValidierungsFehler('Die Rechnung gehört zu einem anderen Kunden');
      pruefeNichtVorRechnung(row, e.datum);
      const anteile = this.pruefeTeil(row, e.betragCent);
      const umbuchung = row.versteuerung === 'ist' && umbuchungsZeilen(anteile).length > 0
        ? this.buchungen.erstellen({ art: 'manuell', datum: e.datum, text: `Ist-Umbuchung USt · ${row.nummer} (Guthaben)`, zeilen: umbuchungsZeilen(anteile) })
        : null;
      const ins = this.db.prepare(`INSERT INTO zahlung_zuordnung (buchung_id, rechnung_id, kunde_id, art, datum, betrag_cent, netto_json, umbuchung_id, aus_guthaben) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)`);
      ins.run(null, kundeId, 'guthaben', e.datum, e.betragCent, '[]', null, 0);
      ins.run(row.id, kundeId, 'verrechnung', e.datum, e.betragCent, JSON.stringify(anteile), umbuchung?.id ?? null, 1);
    })();
  }

  erstatten(kundeId: number, e: { finanzkonto: string; datum: string; betragCent: Cent }): number {
    return this.zahlungBuchen({ kundeId, finanzkonto: e.finanzkonto, datum: e.datum, betragCent: -e.betragCent, text: 'Erstattung Guthaben', herkunft: 'manuell', teile: [] });
  }
}
