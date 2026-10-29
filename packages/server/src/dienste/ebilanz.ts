import { pruefeSteuernummer, type Cent, type Geschaeftsjahr, type KontoTyp, type RevisionsStatus, type Stammdaten } from '@buchhaltung/shared';
import {
  GUV_ERGEBNIS_POSITION,
  JAHRESERGEBNIS_POSITION,
  STEUER_HABEN_POSITION,
  bebuchteOberpositionen,
  taxonomieAuszug,
  taxonomiePosition,
  xbrlWerte,
  type XbrlEingabe,
  type XbrlWert,
} from '@buchhaltung/shared/taxonomie';
import * as XLSX from 'xlsx';
import type { Db } from '../db/connect';
import { csvAusAuswertung } from '../export/csv';
import { AppFehler } from '../fehler';
import { bilanz } from './auswertungen';
import type { Geschaeftsjahre } from './geschaeftsjahre';
import { bilanzSalden, guvSalden, jahresergebnis } from './salden';
import { leseStammdaten } from './stammdaten';

export interface EbilanzKonto { konto: string; name: string; typ: KontoTyp; saldoCent: Cent; position: string | null; teil: 'bilanz' | 'guv' }
export interface EbilanzFehler { code: 'STAMMDATEN' | 'ZUORDNUNG' | 'BILANZ' | 'SUMMEN' | 'ERGEBNIS'; text: string; konto?: string }
export interface EbilanzPruefung { jahr: number; version: string; status: 'E' | 'V'; fehler: EbilanzFehler[]; warnungen: string[]; konten: EbilanzKonto[] }
/** Steuerlicher Betriebsvermögensvergleich (Berichtsbestandteil BVV) einer Kapitalgesellschaft. */
export interface Betriebsvermoegensvergleich { endeCent: Cent; vorjahrCent: Cent; ergebnisCent: Cent; einlagenCent: Cent; entnahmenCent: Cent }

export interface EbilanzDaten {
  jahr: number; version: string; datum: string; status: 'E' | 'V'; revisionStatus: RevisionsStatus; stammdaten: Stammdaten; werte: XbrlWert[];
  konten: EbilanzKonto[]; bvv: Betriebsvermoegensvergleich; erstelltAm: string;
}

const SAMMEL = '9990';

/** Eigenkapital laut Bilanz, negativ bei nicht durch Eigenkapital gedecktem Fehlbetrag. */
function eigenkapital(db: Db, jahr: number): Cent {
  const b = bilanz(db, jahr);
  return (b.passiva.find((p) => p.schluessel === 'EK')?.betragCent ?? 0) - (b.aktiva.find((p) => p.schluessel === 'FEHLBETRAG')?.betragCent ?? 0);
}

/**
 * Betriebsvermögen = Eigenkapital zum Ende des Jahres und des Vorjahres. Was sich neben dem Jahresergebnis am
 * Eigenkapital ändert, gilt als Einlage (Kapitalzuführung) bzw. Entnahme (Ausschüttung); beides in einem Jahr erscheint saldiert.
 */
export function betriebsvermoegensvergleich(db: Db, jahr: number): Betriebsvermoegensvergleich {
  const endeCent = eigenkapital(db, jahr);
  const vorjahrCent = eigenkapital(db, jahr - 1);
  const ergebnisCent = jahresergebnis(db, jahr);
  const rest = endeCent - vorjahrCent - ergebnisCent;
  return { endeCent, vorjahrCent, ergebnisCent, einlagenCent: Math.max(rest, 0), entnahmenCent: Math.max(-rest, 0) };
}

/** Konten mit Saldo ≠ 0 und ihrer Position; Steuerkonten mit Haben-Saldo gehen auf die sonstigen Verbindlichkeiten. */
export function ebilanzKonten(db: Db, jahr: number): EbilanzKonto[] {
  const position = db.prepare('SELECT taxonomie_position AS p FROM konto WHERE nummer = ?');
  const pos = (konto: string) => (position.get(konto) as { p: string | null } | undefined)?.p ?? null;
  const bilanzKonten = bilanzSalden(db, `${jahr}-12-31`)
    .filter((k) => k.konto !== SAMMEL)
    .map((k) => ({ ...k, teil: 'bilanz' as const, position: k.typ === 'steuer' && k.saldoCent < 0 ? STEUER_HABEN_POSITION : pos(k.konto) }));
  const guvKonten = guvSalden(db, jahr).map((k) => ({ ...k, teil: 'guv' as const, position: pos(k.konto) }));
  return [...bilanzKonten, ...guvKonten];
}

function versionDesJahres(jahre: Geschaeftsjahre, jahr: number): { version: string; status: 'E' | 'V'; jahrStatus: Geschaeftsjahr['status'] } {
  const gj = jahre.holeOderFehler(jahr);
  return { version: gj.taxonomieVersion, status: gj.status === 'abgeschlossen' ? 'E' : 'V', jahrStatus: gj.status };
}

function eingabenFuer(db: Db, jahr: number, konten: EbilanzKonto[]): XbrlEingabe[] {
  const eingaben = konten.filter((k) => k.position !== null).map((k) => ({ position: k.position!, saldoCent: k.saldoCent }));
  // Jahresüberschuss in der Bilanz: Haben-Saldo in Höhe des Ergebnisses (die Ergebnisbuchung läuft über 9990 und zählt nicht).
  eingaben.push({ position: JAHRESERGEBNIS_POSITION, saldoCent: -jahresergebnis(db, jahr) });
  return eingaben;
}

const euro = (cent: Cent) => (cent / 100).toFixed(2).replace('.', ',');

export function pruefeEbilanz(db: Db, jahre: Geschaeftsjahre, jahr: number): EbilanzPruefung {
  return pruefe(db, jahre, jahr).pruefung;
}

function pruefe(db: Db, jahre: Geschaeftsjahre, jahr: number): { pruefung: EbilanzPruefung; stammdaten: Stammdaten; werte: XbrlWert[] } {
  const { version, status, jahrStatus } = versionDesJahres(jahre, jahr);
  const auszug = taxonomieAuszug(version);
  const s = leseStammdaten(db);
  const fehler: EbilanzFehler[] = [];
  const warnungen: string[] = [];
  const fehlend = [
    s.firma ? null : 'Firma',
    s.ort ? null : 'Ort',
    s.finanzamt ? null : 'Finanzamt',
    pruefeSteuernummer(s.steuernummer, s.bundesland) ? null : 'Steuernummer',
  ].filter((x): x is string => x !== null);
  if (fehlend.length > 0) fehler.push({ code: 'STAMMDATEN', text: `Stammdaten unvollständig: ${fehlend.join(', ')}` });
  const konten = ebilanzKonten(db, jahr);
  for (const k of konten) {
    if (k.position === null) fehler.push({ code: 'ZUORDNUNG', text: `Konto ${k.konto} ${k.name} hat keine E-Bilanz-Position`, konto: k.konto });
    else if (!taxonomiePosition(auszug, k.position)) {
      fehler.push({ code: 'ZUORDNUNG', text: `Konto ${k.konto}: Position ${k.position} gibt es in Taxonomie ${version} nicht`, konto: k.konto });
    }
  }
  const bi = bilanz(db, jahr);
  if (bi.differenzCent !== 0) fehler.push({ code: 'BILANZ', text: `Bilanz geht nicht auf (Differenz ${euro(bi.differenzCent)} €)` });
  let xbrl: XbrlWert[] = [];
  if (!fehler.some((f) => f.code === 'ZUORDNUNG')) {
    const eingaben = eingabenFuer(db, jahr, konten);
    // Oberposition = Σ Unterpositionen: ein direkter Betrag auf der Oberposition widerspräche der Rechenregel, sobald eine
    // Unterposition in der Datei steht (auch als NIL).
    for (const ober of bebuchteOberpositionen(auszug, eingaben)) {
      const betroffen = konten.filter((k) => k.position === ober);
      const text = (konto: string) =>
        `Konto ${konto} ist auf die Oberposition ${ober} gebucht, die eBilanz-Online aus ihren Unterpositionen errechnet; Konto einer Unterposition zuordnen`;
      if (betroffen.length === 0) fehler.push({ code: 'ZUORDNUNG', text: text('(Jahresergebnis)') });
      for (const k of betroffen) fehler.push({ code: 'ZUORDNUNG', text: text(k.konto), konto: k.konto });
    }
    xbrl = xbrlWerte(auszug, eingaben);
    const werte = new Map(xbrl.map((w) => [w.position.name, w.wertCent]));
    const aktiva = werte.get('bs.ass') ?? 0;
    const passiva = werte.get('bs.eqLiab') ?? 0;
    if (aktiva !== passiva) {
      fehler.push({ code: 'SUMMEN', text: `Summe Aktiva ${euro(aktiva)} € ≠ Summe Passiva ${euro(passiva)} € nach Taxonomie-Zuordnung` });
    }
    if ((werte.get(GUV_ERGEBNIS_POSITION) ?? 0) !== (werte.get(JAHRESERGEBNIS_POSITION) ?? 0)) {
      fehler.push({ code: 'ERGEBNIS', text: 'Jahresergebnis der GuV weicht vom Jahresüberschuss der Bilanz ab; Zuordnung der GuV-Konten prüfen' });
    }
  }
  if (jahrStatus === 'geaendert_nach_abschluss') {
    warnungen.push(`Das Jahr ${jahr} wurde nach dem Abschluss geändert; Abschlussablauf erneut durchlaufen und das Jahr erneut abschließen. Bis dahin wird die E-Bilanz als „vorläufig“ gekennzeichnet.`);
  } else if (jahrStatus === 'offen') {
    warnungen.push(`Das Jahr ${jahr} ist nicht abgeschlossen; die E-Bilanz wird als „vorläufig“ gekennzeichnet.`);
  }
  return { pruefung: { jahr, version, status, fehler, warnungen, konten }, stammdaten: s, werte: xbrl };
}

/** `revisionStatus`: „erstmalig“ für die erste Übermittlung, „berichtigt“ usw. für eine erneute (§ 4 Abs. 2 EStG, § 153 AO). */
export function ebilanzDaten(db: Db, jahre: Geschaeftsjahre, jahr: number, jetzt: Date, revisionStatus: RevisionsStatus = 'E'): EbilanzDaten {
  const { pruefung: p, stammdaten, werte } = pruefe(db, jahre, jahr);
  if (p.fehler.length > 0) throw new AppFehler('EBILANZ_PRUEFUNG', `E-Bilanz ${jahr}: ${p.fehler.length} Prüffehler`, 422, p);
  return {
    jahr,
    version: p.version,
    datum: taxonomieAuszug(p.version).datum,
    status: p.status,
    revisionStatus,
    stammdaten,
    werte,
    konten: p.konten,
    bvv: betriebsvermoegensvergleich(db, jahr),
    erstelltAm: jetzt.toISOString(),
  };
}

/** Kontensalden für den Excel-Import „Kontensalden für Zuordnung“ in eBilanz-Online; XLSX mit Zahl in Euro, CSV deutsch. */
export function kontensaldenDateien(db: Db, jahr: number): { xlsx: Buffer; csv: Buffer } {
  const konten = ebilanzKonten(db, jahr);
  const kopf = ['Kontonummer', 'Kontobezeichnung', 'Saldo', 'Taxonomie-Position'] as const;
  const blatt = XLSX.utils.aoa_to_sheet([[...kopf], ...konten.map((k) => [k.konto, k.name, k.saldoCent / 100, k.position ?? ''])]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, blatt, `Kontensalden ${jahr}`);
  const xlsx = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const csv = csvAusAuswertung({
    titel: `Kontensalden ${jahr}`,
    jahr,
    dateiname: '',
    querformat: false,
    tabellen: [
      {
        titel: '',
        spalten: [
          { titel: kopf[0], art: 'text' },
          { titel: kopf[1], art: 'text' },
          { titel: kopf[2], art: 'betrag' },
          { titel: kopf[3], art: 'text' },
        ],
        zeilen: konten.map((k) => ({ zellen: [k.konto, k.name, k.saldoCent, k.position] })),
      },
    ],
  });
  return { xlsx, csv };
}
