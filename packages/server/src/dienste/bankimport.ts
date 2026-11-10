import {
  ENTGELT_KONTO,
  erkenneTrennzeichen,
  parseCsv,
  parseCsvBetrag,
  parseCsvDatum,
  type BankimportProfil,
  type BankimportProfilEingabe,
  type BankimportUebernehmen,
  type Buchung,
  type Cent,
  formatEuro,
  type KontoauszugSaldoEingabe,
  type SteuerschluesselCode,
  type Trennzeichen,
} from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { KonfliktFehler, NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import { entgeltAusText, gegenparteiSchluessel, kurztext, landVorschlag, textTeile, zusammenziehen } from './bankimportText';
import type { Buchungen } from './buchungen';
import { schreibeKlaerung } from './klaerung';
import { abgleichPosten, gleicheAb, namePasst, type RechnungsVorschlag } from './rechnung/abgleich';
import type { Zahlungen } from './rechnung/zahlungen';
import { vorlageVorschlag } from './vorlagen';

export type Kodierung = 'utf-8' | 'windows-1252';

/** UTF-8 mit BOM oder gültiges UTF-8 → utf-8; sonst windows-1252 (deckt ISO-8859-1 ab). */
export function dekodiere(puffer: Buffer, kodierung?: Kodierung): { text: string; kodierung: Kodierung } {
  if (kodierung) return { text: new TextDecoder(kodierung).decode(puffer), kodierung };
  if (puffer.length >= 3 && puffer[0] === 0xef && puffer[1] === 0xbb && puffer[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(puffer), kodierung: 'utf-8' };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(puffer), kodierung: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(puffer), kodierung: 'windows-1252' };
  }
}

export interface CsvErkennung {
  trennzeichen: Trennzeichen;
  kodierung: Kodierung;
  kopfzeilenUeberspringen: number;
  kopfzeile: string[];
  zeilen: string[][];
  zeilenGesamt: number;
}

/** parseCsv mit Lesefehlern (z. B. nicht geschlossenes Anführungszeichen) als ValidierungsFehler, damit die API 400 antwortet. */
function leseCsv(text: string, trennzeichen: Trennzeichen): string[][] {
  try {
    return parseCsv(text, trennzeichen);
  } catch (e) {
    throw new ValidierungsFehler(e instanceof Error ? e.message : String(e));
  }
}

/** Erkennt Trennzeichen und Kodierung; die Kopfzeile ist die erste Zeile mit der größten Spaltenzahl (Vorspannzeilen davor werden übersprungen). */
export function erkenneCsv(puffer: Buffer): CsvErkennung {
  const { text, kodierung } = dekodiere(puffer);
  const trennzeichen = erkenneTrennzeichen(text);
  const alle = leseCsv(text, trennzeichen);
  if (alle.length === 0) throw new ValidierungsFehler('CSV-Datei ist leer');
  const maxSpalten = alle.reduce((max, z) => Math.max(max, z.length), 0);
  const kopfIndex = alle.findIndex((z) => z.length === maxSpalten);
  const kopfzeile = alle[kopfIndex]!.map((s) => s.trim());
  return {
    trennzeichen,
    kodierung,
    kopfzeilenUeberspringen: kopfIndex,
    kopfzeile,
    zeilen: alle.slice(kopfIndex + 1, kopfIndex + 6),
    zeilenGesamt: alle.length - kopfIndex - 1,
  };
}

export type VorschlagQuelle = 'vorlage' | 'historie' | 'land' | 'rechnung' | 'kunde';

export interface Vorschlag {
  quelle: VorschlagQuelle;
  vorlageId: number | null;
  name: string;
  /** null beim Länderkürzel: nur der Steuerschlüssel wird vorgeschlagen. */
  gegenkonto: string | null;
  steuerschluessel: SteuerschluesselCode;
  /** Zahlung auf offene Rechnungen (Quelle „rechnung“). */
  rechnung?: RechnungsVorschlag;
  /** Gegenpartei ist ein Kunde mit offenen Rechnungen (Quelle „kunde“): Zahlung erst zuordnen statt als Erlös buchen. */
  kundeId?: number;
}

export interface VorschauZeile {
  nr: number;
  datum: string | null;
  betragCent: Cent | null;
  /** Buchungstext „Gegenpartei · Zweck“ */
  text: string;
  saldoCent: Cent | null;
  gegenpartei: string;
  /** Auslandseinsatzentgelt, das auf 4970 abgespalten wird; 0 = keins */
  entgeltCent: Cent;
  /** Originaltext aller zugeordneten Spalten, wird Notiz der Buchung */
  notiz: string;
  vorschlag: Vorschlag | null;
  /** sicher bereits importiert (gleiches Datum, gleicher Betrag, gleicher Text) */
  duplikat: boolean;
  /** Belegnummer einer anderen Buchung mit gleichem Datum und Betrag auf dem Finanzkonto */
  moeglichesDuplikat: string | null;
  fehler: string | null;
}

interface HistorieEintrag {
  schluessel: string;
  richtung: 'ausgabe' | 'einnahme';
  belegnummer: string;
  gegenkonto: string;
  steuerschluessel: SteuerschluesselCode;
}

export interface UebernahmeErgebnis {
  gebucht: number;
  klaerung: number;
  uebersprungen: number;
  saldoGespeichert: boolean;
}

export interface KontoauszugSaldo {
  id: number;
  konto: string;
  datum: string;
  saldoCent: Cent;
}

interface ProfilRow {
  id: number;
  name: string;
  finanzkonto: string;
  trennzeichen: Trennzeichen;
  kodierung: Kodierung;
  kopfzeilen_ueberspringen: number;
  spalte_datum: string;
  spalte_betrag: string;
  spalte_text: string;
  spalte_empfaenger: string | null;
  spalte_sender: string | null;
  spalte_zweck: string | null;
  spalte_saldo: string | null;
  datumsformat: BankimportProfil['datumsformat'];
  dezimaltrenner: BankimportProfil['dezimaltrenner'];
}

const PROFIL_SELECT = `SELECT p.id, p.name, k.nummer AS finanzkonto, p.trennzeichen, p.kodierung, p.kopfzeilen_ueberspringen, p.spalte_datum, p.spalte_betrag,
  p.spalte_text, p.spalte_empfaenger, p.spalte_sender, p.spalte_zweck, p.spalte_saldo, p.datumsformat, p.dezimaltrenner
  FROM bankimport_profil p JOIN konto k ON k.id = p.finanzkonto_id`;

const mapProfil = (r: ProfilRow): BankimportProfil => ({
  id: r.id,
  name: r.name,
  finanzkonto: r.finanzkonto,
  trennzeichen: r.trennzeichen,
  kodierung: r.kodierung,
  kopfzeilenUeberspringen: r.kopfzeilen_ueberspringen,
  spalteDatum: r.spalte_datum,
  spalteBetrag: r.spalte_betrag,
  spalteText: r.spalte_text,
  spalteEmpfaenger: r.spalte_empfaenger,
  spalteSender: r.spalte_sender,
  spalteZweck: r.spalte_zweck,
  spalteSaldo: r.spalte_saldo,
  datumsformat: r.datumsformat,
  dezimaltrenner: r.dezimaltrenner,
});

const FORDERUNGEN_KONTO = '1400';
/** Das Länderkürzel am Ende des Kurztexts gilt nur bei Kartenzahlungen; bei Überweisungen wären Rechtsformen wie „SE“ fälschlich Länder. */
const KARTENZAHLUNG = /Karte Nr\.|Kartenzahlung/i;

const normalisiere = (t: string): string => t.toLowerCase().replace(/\s+/g, ' ').trim();

/** Ids aller Buchungen, die durch eine Stornobuchung aufgehoben wurden. */
function stornierteIds(buchungen: Buchung[]): Set<number> {
  const ids = new Set<number>();
  for (const b of buchungen) if (b.stornoFuerId !== null) ids.add(b.stornoFuerId);
  return ids;
}

function kontoId(db: Db, nummer: string): number {
  const k = db.prepare('SELECT id FROM konto WHERE nummer = ?').get(nummer) as { id: number } | undefined;
  if (!k) throw new NichtGefundenFehler(`Konto ${nummer}`);
  return k.id;
}

export class Bankimport {
  constructor(
    private readonly db: Db,
    private readonly buchungen: Buchungen,
    private readonly zahlungen: Zahlungen | null = null,
  ) {}

  profile(): BankimportProfil[] {
    return (this.db.prepare(`${PROFIL_SELECT} ORDER BY p.id`).all() as ProfilRow[]).map(mapProfil);
  }

  profil(id: number): BankimportProfil {
    const r = this.db.prepare(`${PROFIL_SELECT} WHERE p.id = ?`).get(id) as ProfilRow | undefined;
    if (!r) throw new NichtGefundenFehler(`Bankimport-Profil ${id}`);
    return mapProfil(r);
  }

  profilErstellen(e: BankimportProfilEingabe): BankimportProfil {
    this.pruefeNameFrei(e.name, null);
    const info = this.db
      .prepare(
        `INSERT INTO bankimport_profil (name, finanzkonto_id, trennzeichen, kodierung, kopfzeilen_ueberspringen, spalte_datum, spalte_betrag, spalte_text, spalte_empfaenger, spalte_sender, spalte_zweck, spalte_saldo, datumsformat, dezimaltrenner)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(e.name, kontoId(this.db, e.finanzkonto), e.trennzeichen, e.kodierung, e.kopfzeilenUeberspringen, e.spalteDatum, e.spalteBetrag, e.spalteText, e.spalteEmpfaenger, e.spalteSender, e.spalteZweck, e.spalteSaldo, e.datumsformat, e.dezimaltrenner);
    return this.profil(Number(info.lastInsertRowid));
  }

  profilAendern(id: number, e: BankimportProfilEingabe): BankimportProfil {
    this.profil(id);
    this.pruefeNameFrei(e.name, id);
    this.db
      .prepare(
        `UPDATE bankimport_profil SET name = ?, finanzkonto_id = ?, trennzeichen = ?, kodierung = ?, kopfzeilen_ueberspringen = ?, spalte_datum = ?, spalte_betrag = ?, spalte_text = ?,
         spalte_empfaenger = ?, spalte_sender = ?, spalte_zweck = ?, spalte_saldo = ?, datumsformat = ?, dezimaltrenner = ?, geaendert_am = ? WHERE id = ?`,
      )
      .run(e.name, kontoId(this.db, e.finanzkonto), e.trennzeichen, e.kodierung, e.kopfzeilenUeberspringen, e.spalteDatum, e.spalteBetrag, e.spalteText, e.spalteEmpfaenger, e.spalteSender, e.spalteZweck, e.spalteSaldo, e.datumsformat, e.dezimaltrenner, new Date().toISOString(), id);
    return this.profil(id);
  }

  profilLoeschen(id: number): void {
    const info = this.db.prepare('DELETE FROM bankimport_profil WHERE id = ?').run(id);
    if (info.changes === 0) throw new NichtGefundenFehler(`Bankimport-Profil ${id}`);
  }

  /** Liest die Datei mit dem Profil und liefert je Zeile Text, Entgelt, Vorschlag und Duplikat-Kennzeichen; Lesefehler stehen in `fehler`. */
  vorschau(puffer: Buffer, profilId: number): VorschauZeile[] {
    const p = this.profil(profilId);
    const { text } = dekodiere(puffer, p.kodierung);
    const alle = leseCsv(text, p.trennzeichen);
    const kopf = alle[p.kopfzeilenUeberspringen];
    if (!kopf) throw new ValidierungsFehler('Kopfzeile nicht gefunden; Profil prüfen');
    const spalte = (name: string | null, pflicht: boolean): number | null => {
      if (name === null) return null;
      const i = kopf.findIndex((s) => s.trim() === name);
      if (i < 0) {
        if (pflicht) throw new ValidierungsFehler(`Spalte „${name}“ fehlt in der Datei`);
        return null;
      }
      return i;
    };
    const iDatum = spalte(p.spalteDatum, true)!;
    const iBetrag = spalte(p.spalteBetrag, true)!;
    const iText = spalte(p.spalteText, true)!;
    const iEmpfaenger = spalte(p.spalteEmpfaenger, false);
    const iSender = spalte(p.spalteSender, false);
    const iZweck = spalte(p.spalteZweck, false);
    const iSaldo = spalte(p.spalteSaldo, false);
    const buchungen = this.buchungen.liste();
    const vorhandene = this.vorhandeneSchluessel(buchungen);
    const aehnliche = this.belegeAufFinanzkonto(buchungen, p.finanzkonto);
    const historie = this.historie(buchungen, p.finanzkonto);
    const posten = abgleichPosten(this.db);

    return alle.slice(p.kopfzeilenUeberspringen + 1).map((z, idx) => {
      const zelle = (i: number | null): string => (i !== null ? (z[i] ?? '').trim() : '');
      const roh = zusammenziehen([zelle(iEmpfaenger), zelle(iSender), zelle(iText), zelle(iZweck)].filter((s) => s !== '').join(' '));
      let datum: string | null = null;
      let betragCent: Cent | null = null;
      let saldoCent: Cent | null = null;
      let fehler: string | null = null;
      try {
        datum = parseCsvDatum(zelle(iDatum), p.datumsformat);
        betragCent = parseCsvBetrag(zelle(iBetrag), p.dezimaltrenner);
        if (betragCent === 0) throw new Error('Betrag ist null');
        if (iSaldo !== null && zelle(iSaldo) !== '') saldoCent = parseCsvBetrag(zelle(iSaldo), p.dezimaltrenner);
      } catch (e) {
        fehler = (e as Error).message;
      }
      const ausgabe = betragCent !== null && betragCent < 0;
      const kurz = kurztext(zelle(iText));
      const partei = ausgabe ? zelle(iEmpfaenger) || zelle(iSender) : zelle(iSender) || zelle(iEmpfaenger);
      const { gegenpartei, buchungstext } = textTeile({ kurztext: kurz, partei, zweck: zelle(iZweck) });
      const entgelt = fehler === null && ausgabe ? entgeltAusText(zelle(iText)) : 0;
      const entgeltCent = betragCent !== null && entgelt < Math.abs(betragCent) ? entgelt : 0;
      const vorschlag = fehler === null && betragCent !== null ? this.vorschlag(roh, kurz, gegenpartei, ausgabe ? 'ausgabe' : 'einnahme', historie) : null;
      const rv = fehler === null && betragCent !== null && betragCent > 0 && datum !== null ? gleicheAb({ betragCent, text: buchungstext, gegenpartei }, posten.filter((x) => x.rechnungsdatum <= datum!)) : null;
      const kunde = !rv && fehler === null && betragCent !== null && betragCent > 0 ? posten.find((x) => namePasst(x.kundeName, `${gegenpartei} ${buchungstext}`)) : undefined;
      const vorschlagMitRechnung: Vorschlag | null = rv
        ? { quelle: 'rechnung', vorlageId: null, name: `Zahlung zu ${rv.teile.map((t) => t.nummer).join(', ')}`, gegenkonto: '1400', steuerschluessel: 'KEIN', rechnung: rv }
        : kunde
          ? { quelle: 'kunde', vorlageId: null, name: 'Kunde mit offenen Rechnungen – Zahlung zuordnen', gegenkonto: null, steuerschluessel: 'KEIN', kundeId: kunde.kundeId }
          : vorschlag;
      const duplikat = datum !== null && betragCent !== null && vorhandene.has(`${datum}|${Math.abs(betragCent)}|${normalisiere(buchungstext)}`);
      const moeglichesDuplikat =
        !duplikat && datum !== null && betragCent !== null ? (aehnliche.get(`${datum}|${ausgabe ? 'haben' : 'soll'}|${Math.abs(betragCent)}`) ?? null) : null;
      return { nr: idx + 1, datum, betragCent, text: buchungstext, saldoCent, gegenpartei, entgeltCent, notiz: roh.slice(0, 1000), vorschlag: vorschlagMitRechnung, duplikat, moeglichesDuplikat, fehler };
    });
  }

  /**
   * Vorschlag in der Reihenfolge Vorlage → letzte Buchung derselben Gegenpartei → Länderkürzel.
   * Der Länderkürzel-Schritt gilt nur für ausgehende Kartenzahlungen und wertet den kurzen Buchungstext aus,
   * nicht die Gegenpartei-Spalte: Die Empfänger-Spalte der Commerzbank kürzt das Länderkürzel ab.
   */
  private vorschlag(roh: string, kurz: string, gegenpartei: string, richtung: 'ausgabe' | 'einnahme', historie: HistorieEintrag[]): Vorschlag | null {
    const v = vorlageVorschlag(this.db, roh, richtung);
    if (v) return { quelle: 'vorlage', vorlageId: v.id, name: v.name, gegenkonto: v.gegenkonto, steuerschluessel: v.steuerschluessel };
    const schluessel = gegenparteiSchluessel(gegenpartei);
    const h = schluessel ? historie.find((x) => x.schluessel === schluessel && x.richtung === richtung) : undefined;
    if (h) return { quelle: 'historie', vorlageId: null, name: `wie Beleg ${h.belegnummer}`, gegenkonto: h.gegenkonto, steuerschluessel: h.steuerschluessel };
    if (richtung === 'ausgabe' && KARTENZAHLUNG.test(roh)) {
      const l = landVorschlag(kurz);
      if (l) return { quelle: 'land', vorlageId: null, name: `Land ${l.land}`, gegenkonto: null, steuerschluessel: l.steuerschluessel };
    }
    return null;
  }

  /** Kontierung für einen Text außerhalb des CSV-Imports (etwa einen Beleg): Vorlage, sonst letzte Buchung derselben Gegenpartei. */
  kontierungsVorschlag(text: string, gegenpartei: string, richtung: 'ausgabe' | 'einnahme', finanzkonto = '1200'): Vorschlag | null {
    return this.vorschlag(text, '', gegenpartei, richtung, this.historie(this.buchungen.liste(), finanzkonto));
  }

  /** Buchungen mit einer Zeile auf dem Finanzkonto, neueste zuerst, mit Sachkonto und Steuerschlüssel der größten Sachzeile. */
  private historie(buchungen: Buchung[], finanzkonto: string): HistorieEintrag[] {
    const steuerkonten = new Set((this.db.prepare(`SELECT nummer FROM konto WHERE typ = 'steuer'`).all() as { nummer: string }[]).map((r) => r.nummer));
    const storniert = stornierteIds(buchungen);
    const sortiert = buchungen
      .filter((b) => b.abschlussSchritt === null && b.stornoFuerId === null && !storniert.has(b.id))
      .sort((a, b) => (a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : b.id - a.id));
    const eintraege: HistorieEintrag[] = [];
    for (const b of sortiert) {
      const finanz = b.zeilen.find((z) => z.konto === finanzkonto);
      if (!finanz) continue;
      const sach = b.zeilen
        .filter((z) => z.konto !== finanzkonto && !steuerkonten.has(z.konto) && z.konto !== ENTGELT_KONTO)
        .sort((x, y) => y.betragCent - x.betragCent)[0];
      const schluessel = gegenparteiSchluessel(b.text);
      // Rechnungszahlungen (1400) taugen nicht als Vorlage: ohne Rechnungsbezug bliebe der offene Posten stehen
      if (!sach || !schluessel || sach.konto === FORDERUNGEN_KONTO) continue;
      eintraege.push({ schluessel, richtung: finanz.seite === 'haben' ? 'ausgabe' : 'einnahme', belegnummer: b.belegnummer, gegenkonto: sach.konto, steuerschluessel: sach.steuerschluessel ?? 'KEIN' });
    }
    return eintraege;
  }

  /** Schlüssel (Datum | Seite | Betrag) → Belegnummer aller Zeilen auf dem Finanzkonto. */
  private belegeAufFinanzkonto(buchungen: Buchung[], finanzkonto: string): Map<string, string> {
    const m = new Map<string, string>();
    const storniert = stornierteIds(buchungen);
    for (const b of buchungen.filter((x) => x.stornoFuerId === null && !storniert.has(x.id))) for (const z of b.zeilen) if (z.konto === finanzkonto) m.set(`${b.datum}|${z.seite}|${z.betragCent}`, b.belegnummer);
    return m;
  }

  /** Bucht bestätigte Zeilen als einfache Buchungen, legt Klärungen an, speichert den Kontoauszugssaldo; alles in einer Transaktion. */
  uebernehmen(e: BankimportUebernehmen): UebernahmeErgebnis {
    const p = this.profil(e.profilId);
    return this.db.transaction(() => {
      let gebucht = 0;
      let klaerung = 0;
      let uebersprungen = 0;
      for (const z of e.zeilen) {
        if (z.aktion === 'ueberspringen') {
          uebersprungen++;
          continue;
        }
        const ausgabe = z.betragCent < 0;
        if (z.aktion === 'klaerung') {
          schreibeKlaerung(this.db, {
            quelle: 'bankimport',
            quelleReferenz: p.name,
            datum: z.datum,
            betragCent: z.betragCent,
            text: z.text,
            vorschlagKonto: ausgabe ? z.gegenkonto : p.finanzkonto,
            vorschlagGegenkonto: ausgabe ? p.finanzkonto : z.gegenkonto,
            vorschlagSteuerschluessel: z.steuerschluessel,
            hinweis: z.entgeltCent && z.entgeltCent > 0 ? `Aus Bank-Import ohne Zuordnung; davon Entgelt ${formatEuro(z.entgeltCent)} → ${ENTGELT_KONTO}` : 'Aus Bank-Import ohne Zuordnung',
          });
          klaerung++;
          continue;
        }
        if (z.rechnungen) {
          if (!this.zahlungen || z.kundeId === undefined) throw new ValidierungsFehler(`Zeile ${z.datum}: Rechnungszahlung ohne Kunde`);
          if (z.entgeltCent) throw new ValidierungsFehler(`Zeile ${z.datum}: Rechnungszahlung mit abgespaltenem Entgelt ist nicht möglich`);
          this.zahlungen.zahlungBuchen({ kundeId: z.kundeId, finanzkonto: p.finanzkonto, datum: z.datum, betragCent: z.betragCent, text: z.text, ...(z.notiz ? { notiz: z.notiz } : {}), herkunft: 'bankimport', teile: z.rechnungen });
          gebucht++;
          continue;
        }
        if (!z.gegenkonto) throw new ValidierungsFehler(`Zeile ${z.datum} „${z.text}“: Gegenkonto fehlt`);
        if (z.gegenkonto === FORDERUNGEN_KONTO) throw new ValidierungsFehler(`Zeile ${z.datum} „${z.text}“: Zahlungen auf Forderungen (1400) nur mit Rechnungszuordnung buchen; Zeile in die Klärung geben oder die Rechnung wählen`);
        this.buchungen.erstellen(
          {
            art: 'einfach',
            datum: z.datum,
            text: z.text,
            richtung: ausgabe ? 'ausgabe' : 'einnahme',
            bruttoCent: Math.abs(z.betragCent),
            finanzkonto: p.finanzkonto,
            gegenkonto: z.gegenkonto,
            steuerschluessel: z.steuerschluessel,
            vorlageId: z.vorlageId,
            ...(z.projektId !== undefined ? { projektId: z.projektId } : {}),
            ...(z.entgeltCent ? { entgeltCent: z.entgeltCent } : {}),
            ...(z.notiz ? { notiz: z.notiz } : {}),
          },
          'bankimport',
        );
        gebucht++;
      }
      let saldoGespeichert = false;
      if (e.saldo) {
        speichereKontoauszugSaldo(this.db, { konto: p.finanzkonto, datum: e.saldo.datum, saldoCent: e.saldo.saldoCent });
        saldoGespeichert = true;
      }
      return { gebucht, klaerung, uebersprungen, saldoGespeichert };
    })();
  }

  /** Schlüssel (Datum | Bruttobetrag | normalisierter Text) aller Buchungen aus dem Bank-Import; der Bruttobetrag ist die größte Zeile. */
  private vorhandeneSchluessel(buchungen: Buchung[]): Set<string> {
    const s = new Set<string>();
    for (const b of buchungen) {
      if (b.herkunft !== 'bankimport') continue;
      const brutto = Math.max(...b.zeilen.map((z) => z.betragCent));
      s.add(`${b.datum}|${brutto}|${normalisiere(b.text)}`);
    }
    return s;
  }

  private pruefeNameFrei(name: string, ausserId: number | null): void {
    const t = this.db.prepare('SELECT id FROM bankimport_profil WHERE name = ?').get(name) as { id: number } | undefined;
    if (t && t.id !== ausserId) throw new KonfliktFehler(`Profil „${name}“ existiert bereits`);
  }
}

interface SaldoRow {
  id: number;
  konto: string;
  datum: string;
  saldo_cent: number;
}
const SALDO_SELECT = `SELECT s.id, k.nummer AS konto, s.datum, s.saldo_cent FROM kontoauszug_saldo s JOIN konto k ON k.id = s.konto_id`;
const mapSaldo = (r: SaldoRow): KontoauszugSaldo => ({ id: r.id, konto: r.konto, datum: r.datum, saldoCent: r.saldo_cent });

export function speichereKontoauszugSaldo(db: Db, e: KontoauszugSaldoEingabe): KontoauszugSaldo {
  const id = kontoId(db, e.konto);
  db.prepare('INSERT OR REPLACE INTO kontoauszug_saldo (konto_id, datum, saldo_cent) VALUES (?, ?, ?)').run(id, e.datum, e.saldoCent);
  return mapSaldo(db.prepare(`${SALDO_SELECT} WHERE s.konto_id = ? AND s.datum = ?`).get(id, e.datum) as SaldoRow);
}

export function leseKontoauszugSalden(db: Db, konto?: string, jahr?: number): KontoauszugSaldo[] {
  const bedingungen: string[] = [];
  const params: unknown[] = [];
  if (konto !== undefined) {
    bedingungen.push('k.nummer = ?');
    params.push(konto);
  }
  if (jahr !== undefined) {
    bedingungen.push('s.datum LIKE ?');
    params.push(`${jahr}-%`);
  }
  const where = bedingungen.length ? `WHERE ${bedingungen.join(' AND ')}` : '';
  return (db.prepare(`${SALDO_SELECT} ${where} ORDER BY s.datum, k.nummer`).all(...params) as SaldoRow[]).map(mapSaldo);
}

export function letzterKontoauszugSaldo(db: Db, konto: string, jahr: number): KontoauszugSaldo | null {
  return leseKontoauszugSalden(db, konto, jahr).at(-1) ?? null;
}
