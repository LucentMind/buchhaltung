import { afaPlan, jahrVon, type AfaAnlage, type AfaJahr, type Anlage, type AnlageEingabe, type Cent, type KontoTyp, type ZeileEingabe } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import type { Geschaeftsjahre } from './geschaeftsjahre';

/** Geringwertige Wirtschaftsgüter: Sofortabschreibung bis 800 € netto (§ 6 Abs. 2 EStG). */
export const GWG_GRENZE_CENT = 80_000;

export interface AfaSollPosition {
  anlageId: number;
  bezeichnung: string;
  afaCent: Cent;
  zeilen: ZeileEingabe[];
}

export interface AnlagenspiegelZeile {
  anlageId: number;
  bezeichnung: string;
  konto: string;
  anschaffungDatum: string;
  anschaffungCent: Cent;
  zugangCent: Cent;
  abgangCent: Cent;
  buchwertBeginnCent: Cent;
  afaKumuliertBeginnCent: Cent;
  afaJahrCent: Cent;
  afaKumuliertEndeCent: Cent;
  buchwertEndeCent: Cent;
}

interface Row {
  id: number;
  bezeichnung: string;
  konto: string;
  konto_name: string;
  afa_konto: string;
  afa_konto_name: string;
  anschaffung_datum: string;
  anschaffung_cent: number;
  nutzungsdauer_monate: number;
  methode: Anlage['methode'];
  restwert_cent: number;
  abgang_datum: string | null;
  anschaffungs_buchung_id: number | null;
  buchwert_start_cent: number | null;
  buchwert_start_jahr: number | null;
  projekt_id: number | null;
}

const SELECT = `SELECT a.id, a.bezeichnung, k.nummer AS konto, k.name AS konto_name, f.nummer AS afa_konto, f.name AS afa_konto_name,
  a.anschaffung_datum, a.anschaffung_cent, a.nutzungsdauer_monate, a.methode, a.restwert_cent, a.abgang_datum,
  a.anschaffungs_buchung_id, a.buchwert_start_cent, a.buchwert_start_jahr, a.projekt_id
  FROM anlage a JOIN konto k ON k.id = a.konto_id JOIN konto f ON f.id = a.afa_konto_id`;

const mapRow = (r: Row): Anlage => ({
  id: r.id,
  bezeichnung: r.bezeichnung,
  konto: r.konto,
  kontoName: r.konto_name,
  afaKonto: r.afa_konto,
  afaKontoName: r.afa_konto_name,
  anschaffungDatum: r.anschaffung_datum,
  anschaffungCent: r.anschaffung_cent,
  nutzungsdauerMonate: r.nutzungsdauer_monate,
  methode: r.methode,
  restwertCent: r.restwert_cent,
  abgangDatum: r.abgang_datum,
  anschaffungsBuchungId: r.anschaffungs_buchung_id,
  buchwertStartCent: r.buchwert_start_cent,
  buchwertStartJahr: r.buchwert_start_jahr,
  projektId: r.projekt_id,
});

interface AnlagenKonten { konto: string; afaKonto: string }

/** Letztes Jahr, in dem der AfA-Plan noch Werte haben kann (Puffer für Rumpfjahre). */
const planEnde = (a: AfaAnlage): number => Math.max(jahrVon(a.anschaffungDatum), a.buchwertStartJahr ?? 0) + Math.ceil(a.nutzungsdauerMonate / 12) + 1;

const afaJeJahr = (a: AfaAnlage, bis: number): Map<number, number> => new Map(afaPlan(a, bis).map((j) => [j.jahr, j.afaCent]));

/** Jahre, deren Buchungen von der Anlage abhängen: Anschaffung, Startjahr einer Altanlage und jedes Jahr mit AfA. */
export function betroffeneJahre(a: AfaAnlage): number[] {
  const jahre = new Set<number>([jahrVon(a.anschaffungDatum)]);
  if (a.buchwertStartJahr !== null) jahre.add(a.buchwertStartJahr);
  for (const [jahr, afa] of afaJeJahr(a, planEnde(a))) if (afa > 0) jahre.add(jahr);
  return [...jahre].sort((x, y) => x - y);
}

/** Jahre, deren AfA-Buchungen sich durch die Änderung ändern, plus altes und neues Anschaffungsjahr. */
export function geaenderteJahre(alt: AfaAnlage & AnlagenKonten, neu: AfaAnlage & AnlagenKonten): number[] {
  const jahre = new Set<number>([jahrVon(alt.anschaffungDatum), jahrVon(neu.anschaffungDatum)]);
  if (alt.buchwertStartJahr !== neu.buchwertStartJahr || alt.buchwertStartCent !== neu.buchwertStartCent) {
    for (const j of [alt.buchwertStartJahr, neu.buchwertStartJahr]) if (j !== null) jahre.add(j);
  }
  const bis = Math.max(planEnde(alt), planEnde(neu));
  const vorher = afaJeJahr(alt, bis);
  const nachher = afaJeJahr(neu, bis);
  const kontenGeaendert = alt.konto !== neu.konto || alt.afaKonto !== neu.afaKonto;
  for (const jahr of new Set([...vorher.keys(), ...nachher.keys()])) {
    const a = vorher.get(jahr) ?? 0;
    const n = nachher.get(jahr) ?? 0;
    if (a !== n || (kontenGeaendert && (a > 0 || n > 0))) jahre.add(jahr);
  }
  return [...jahre].sort((x, y) => x - y);
}

export class Anlagen {
  constructor(
    private readonly db: Db,
    private readonly jahre: Geschaeftsjahre,
  ) {}

  liste(): Anlage[] {
    return (this.db.prepare(`${SELECT} ORDER BY a.anschaffung_datum, a.id`).all() as Row[]).map(mapRow);
  }

  hole(id: number): Anlage {
    const r = this.db.prepare(`${SELECT} WHERE a.id = ?`).get(id) as Row | undefined;
    if (!r) throw new NichtGefundenFehler(`Anlage ${id}`);
    return mapRow(r);
  }

  erstellen(e: AnlageEingabe): Anlage {
    const { kontoId, afaKontoId } = this.pruefeEingabe(e);
    this.pruefeSperreFuer(betroffeneJahre(e));
    this.jahre.pruefeSchreibzugriff(jahrVon(e.anschaffungDatum));
    const info = this.db
      .prepare(
        `INSERT INTO anlage (bezeichnung, konto_id, afa_konto_id, anschaffung_datum, anschaffung_cent, nutzungsdauer_monate, methode, restwert_cent, abgang_datum, anschaffungs_buchung_id, buchwert_start_cent, buchwert_start_jahr)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(e.bezeichnung, kontoId, afaKontoId, e.anschaffungDatum, e.anschaffungCent, e.nutzungsdauerMonate, e.methode, e.restwertCent, e.abgangDatum, e.anschaffungsBuchungId, e.buchwertStartCent, e.buchwertStartJahr);
    return this.hole(Number(info.lastInsertRowid));
  }

  aendern(id: number, e: AnlageEingabe): Anlage {
    const alt = this.hole(id);
    const { kontoId, afaKontoId } = this.pruefeEingabe(e);
    this.pruefeSperreFuer(geaenderteJahre(alt, e));
    this.jahre.pruefeSchreibzugriff(jahrVon(e.anschaffungDatum));
    this.db
      .prepare(
        `UPDATE anlage SET bezeichnung = ?, konto_id = ?, afa_konto_id = ?, anschaffung_datum = ?, anschaffung_cent = ?, nutzungsdauer_monate = ?, methode = ?,
         restwert_cent = ?, abgang_datum = ?, anschaffungs_buchung_id = ?, buchwert_start_cent = ?, buchwert_start_jahr = ?, geaendert_am = ? WHERE id = ?`,
      )
      .run(e.bezeichnung, kontoId, afaKontoId, e.anschaffungDatum, e.anschaffungCent, e.nutzungsdauerMonate, e.methode, e.restwertCent, e.abgangDatum, e.anschaffungsBuchungId, e.buchwertStartCent, e.buchwertStartJahr, new Date().toISOString(), id);
    return this.hole(id);
  }

  loeschen(id: number): void {
    const alt = this.hole(id);
    this.pruefeSperreFuer(betroffeneJahre(alt));
    this.db.prepare('DELETE FROM anlage WHERE id = ?').run(id);
  }

  plan(id: number, bisJahr: number): AfaJahr[] {
    return afaPlan(this.hole(id), bisJahr);
  }

  /** AfA-Buchungen, die der Abschluss für das Jahr erzeugen soll: je Anlage mit AfA > 0 eine Buchung AfA-Konto an Anlagekonto. */
  afaSoll(jahr: number): AfaSollPosition[] {
    const positionen: AfaSollPosition[] = [];
    for (const a of this.liste()) {
      const eintrag = afaPlan(a, jahr).find((j) => j.jahr === jahr);
      if (!eintrag || eintrag.afaCent <= 0) continue;
      positionen.push({
        anlageId: a.id,
        bezeichnung: a.bezeichnung,
        afaCent: eintrag.afaCent,
        zeilen: [
          { konto: a.afaKonto, seite: 'soll', betragCent: eintrag.afaCent, steuerschluessel: null, erzeugtDurchSteuer: false },
          { konto: a.konto, seite: 'haben', betragCent: eintrag.afaCent, steuerschluessel: null, erzeugtDurchSteuer: false },
        ],
      });
    }
    return positionen;
  }

  /** Anlagenspiegel: Anlagen, die im Jahr im Bestand waren (Anschaffung bis Abgang, Altanlagen ab Startjahr). */
  anlagenspiegel(jahr: number): AnlagenspiegelZeile[] {
    const zeilen: AnlagenspiegelZeile[] = [];
    for (const a of this.liste()) {
      const anschaffungJahr = jahrVon(a.anschaffungDatum);
      const abgangJahr = a.abgangDatum ? jahrVon(a.abgangDatum) : null;
      if (anschaffungJahr > jahr) continue;
      if (abgangJahr !== null && abgangJahr < jahr) continue;
      if (a.buchwertStartJahr !== null && a.buchwertStartJahr > jahr) continue;
      const eintrag = afaPlan(a, jahr).find((j) => j.jahr === jahr);
      if (!eintrag) continue;
      const neuImJahr = anschaffungJahr === jahr;
      const buchwertBeginnCent = neuImJahr ? 0 : eintrag.buchwertBeginnCent;
      const afaKumuliertBeginnCent = neuImJahr ? 0 : a.anschaffungCent - eintrag.buchwertBeginnCent;
      zeilen.push({
        anlageId: a.id,
        bezeichnung: a.bezeichnung,
        konto: a.konto,
        anschaffungDatum: a.anschaffungDatum,
        anschaffungCent: a.anschaffungCent,
        zugangCent: neuImJahr ? a.anschaffungCent : 0,
        abgangCent: abgangJahr === jahr ? a.anschaffungCent : 0,
        buchwertBeginnCent,
        afaKumuliertBeginnCent,
        afaJahrCent: eintrag.afaCent,
        afaKumuliertEndeCent: afaKumuliertBeginnCent + eintrag.afaCent,
        buchwertEndeCent: eintrag.buchwertEndeCent,
      });
    }
    return zeilen;
  }

  /** Wirft 423, wenn eines der Jahre gesperrt ist; legt keine neuen Geschäftsjahre an. */
  private pruefeSperreFuer(jahre: number[]): void {
    for (const j of jahre) if (this.jahre.hole(j)) this.jahre.pruefeSchreibzugriff(j);
  }

  private pruefeEingabe(e: AnlageEingabe): { kontoId: number; afaKontoId: number } {
    const konto = this.holeKonto(e.konto);
    const afaKonto = this.holeKonto(e.afaKonto);
    if (konto.typ !== 'aktiv') throw new ValidierungsFehler(`Anlagekonto ${e.konto} muss ein Aktivkonto sein`);
    if (afaKonto.typ !== 'aufwand') throw new ValidierungsFehler(`AfA-Konto ${e.afaKonto} muss ein Aufwandskonto sein`);
    if (e.methode === 'gwg_sofort' && e.anschaffungCent > GWG_GRENZE_CENT) {
      throw new ValidierungsFehler(`GWG-Sofortabschreibung nur bis ${GWG_GRENZE_CENT / 100} € netto`);
    }
    if (e.restwertCent > e.anschaffungCent) throw new ValidierungsFehler('Restwert darf die Anschaffungskosten nicht übersteigen');
    if (e.abgangDatum !== null && e.abgangDatum < e.anschaffungDatum) throw new ValidierungsFehler('Abgang liegt vor der Anschaffung');
    return { kontoId: konto.id, afaKontoId: afaKonto.id };
  }

  private holeKonto(nummer: string): { id: number; typ: KontoTyp } {
    const k = this.db.prepare('SELECT id, typ FROM konto WHERE nummer = ? AND aktiv = 1').get(nummer) as { id: number; typ: KontoTyp } | undefined;
    if (!k) throw new ValidierungsFehler(`Konto ${nummer} existiert nicht oder ist inaktiv`);
    return k;
  }
}
