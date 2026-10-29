import type { Cent } from '../geld';
import type { KontoTyp } from '../konten';
import type { TaxonomieAuszug, TaxonomiePosition } from './typen';
import { TAXONOMIE_6_8 } from './v6_8';
import { TAXONOMIE_6_9 } from './v6_9';

export * from './typen';

export const TAXONOMIE_VERSIONEN = ['6.8', '6.9'] as const;
const AUSZUEGE: Record<string, TaxonomieAuszug> = { '6.8': TAXONOMIE_6_8, '6.9': TAXONOMIE_6_9 };
const INDEX = new Map<TaxonomieAuszug, Map<string, TaxonomiePosition>>();

/** Steuerkonten (Umsatzsteuer) mit Haben-Saldo (Schuld gegenüber dem Finanzamt) gehen auf die Umsatzsteuerverbindlichkeiten (sonstige Verbindlichkeiten, davon aus Steuern). */
export const STEUER_HABEN_POSITION = 'bs.eqLiab.liab.other.theroffTax.vat';
/** Jahresüberschuss/-fehlbetrag in der Bilanz einer Kapitalgesellschaft. */
export const JAHRESERGEBNIS_POSITION = 'bs.eqLiab.equity.netIncome';
/** Jahresüberschuss/-fehlbetrag der GuV nach MicroBilG (Wurzel der GuV im Auszug). */
export const GUV_ERGEBNIS_POSITION = 'ismi.netIncome';

export function taxonomieAuszug(version: string): TaxonomieAuszug {
  const a = AUSZUEGE[version];
  if (!a) throw new Error(`Taxonomie-Version ${version} ist nicht hinterlegt (vorhanden: ${TAXONOMIE_VERSIONEN.join(', ')})`);
  return a;
}

export function taxonomiePosition(auszug: TaxonomieAuszug, name: string): TaxonomiePosition | undefined {
  let m = INDEX.get(auszug);
  if (!m) {
    m = new Map(auszug.positionen.map((p) => [p.name, p]));
    INDEX.set(auszug, m);
  }
  return m.get(name);
}

export interface XbrlEingabe {
  position: string;
  /** Kontosaldo, Soll positiv. */
  saldoCent: Cent;
}
export interface XbrlWert {
  position: TaxonomiePosition;
  /** Wert in Richtung der Saldo-Art der Position (credit: Haben positiv); null = NIL. */
  wertCent: Cent | null;
}

/** Werte aller auszugebenden Positionen: direkte Beträge plus gewichtete Summen der Unterpositionen; leere Mussfelder als NIL, leere Summenmussfelder als 0. */
export function xbrlWerte(auszug: TaxonomieAuszug, eingaben: XbrlEingabe[]): XbrlWert[] {
  const direkt = direkteBetraege(auszug, eingaben);
  const kinder = new Map<string, TaxonomiePosition[]>();
  for (const p of auszug.positionen) if (p.oberposition) kinder.set(p.oberposition, [...(kinder.get(p.oberposition) ?? []), p]);
  const memo = new Map<string, Cent | null>();
  const wert = (p: TaxonomiePosition): Cent | null => {
    const bekannt = memo.get(p.name);
    if (bekannt !== undefined) return bekannt;
    let summe: Cent | null = direkt.get(p.name) ?? null;
    for (const k of kinder.get(p.name) ?? []) {
      const w = wert(k);
      if (w !== null) summe = (summe ?? 0) + k.gewicht * w;
    }
    memo.set(p.name, summe);
    return summe;
  };
  const ergebnis: XbrlWert[] = [];
  for (const p of auszug.positionen) {
    const w = wert(p);
    if (w !== null) ergebnis.push({ position: p, wertCent: w });
    else if (p.kennzeichen === 'muss' || p.kennzeichen === 'mussKontennachweis') ergebnis.push({ position: p, wertCent: null });
    else if (p.kennzeichen === 'summenmuss') ergebnis.push({ position: p, wertCent: 0 });
  }
  return ergebnis;
}

/** Direkte Beträge je Position in Richtung ihrer Saldo-Art (credit: Haben positiv). */
function direkteBetraege(auszug: TaxonomieAuszug, eingaben: XbrlEingabe[]): Map<string, Cent> {
  const direkt = new Map<string, Cent>();
  for (const e of eingaben) {
    const p = taxonomiePosition(auszug, e.position);
    if (!p) throw new Error(`Position ${e.position} gibt es in Taxonomie ${auszug.version} nicht`);
    direkt.set(p.name, (direkt.get(p.name) ?? 0) + (p.saldo === 'debit' ? e.saldoCent : -e.saldoCent));
  }
  return direkt;
}

/**
 * Positionen mit direktem Betrag ≠ 0, von denen zugleich eine Unterposition ausgegeben wird (mit Wert, 0 eines
 * Summenmussfelds oder NIL eines Mussfelds). Die Rechenlinkbase verlangt Oberposition = Σ Unterpositionen; eBilanz-Online
 * errechnet die Oberposition dann aus den Unterpositionen neu und verwirft den direkten Betrag. Reihenfolge wie im Auszug.
 */
export function bebuchteOberpositionen(auszug: TaxonomieAuszug, eingaben: XbrlEingabe[]): string[] {
  const direkt = direkteBetraege(auszug, eingaben);
  const ausgegeben = new Set(xbrlWerte(auszug, eingaben).map((w) => w.position.name));
  const konflikt = new Set<string>();
  for (const p of auszug.positionen) {
    if (p.oberposition && ausgegeben.has(p.name) && (direkt.get(p.oberposition) ?? 0) !== 0) konflikt.add(p.oberposition);
  }
  return auszug.positionen.filter((p) => konflikt.has(p.name)).map((p) => p.name);
}

export function sucheTaxonomie(auszug: TaxonomieAuszug, suche: string, max = 50): TaxonomiePosition[] {
  const s = suche.trim().toLowerCase();
  if (!s) return [];
  return auszug.positionen.filter((p) => p.name.toLowerCase().includes(s) || p.bezeichnung.toLowerCase().includes(s)).slice(0, max);
}

const IS = 'is.netIncome.regular.operatingTC';
const SALES = `${IS}.grossTradingProfit.totalOutput.netSales.grossSales`;

/** Feste Zuordnung der vorbelegten Konten (Spec 4.2) zur Kerntaxonomie, steuerliche Sicht. */
const EINZEL: Record<string, string> = {
  '0027': 'bs.ass.fixAss.intan.concessionBrands.software',
  '0490': 'bs.ass.fixAss.tan.otherEquipm.otherbga',
  '0800': 'bs.eqLiab.equity.subscribed.corp',
  '0860': 'bs.eqLiab.equity.retainedEarnings',
  '0867': 'bs.eqLiab.equity.retainedEarnings',
  '0868': 'bs.eqLiab.equity.retainedEarnings',
  '0955': 'bs.eqLiab.accruals.tax.kst',
  '1000': 'bs.ass.currAss.cashEquiv.cash',
  '1200': 'bs.ass.currAss.cashEquiv.bank',
  '1360': 'bs.ass.currAss.cashEquiv.bank',
  // Nicht die Oberposition „Forderungen aus L+L“: deren Mussfeld „gegen Gesellschafter“ steht als NIL in der Datei.
  '1400': 'bs.ass.currAss.receiv.trade.other',
  '1600': 'bs.eqLiab.liab.trade.genOther',
  '2200': 'is.netIncome.tax.kst',
  '2208': 'is.netIncome.tax.soli',
  '4320': 'is.netIncome.tax.gewst',
  '4360': `${IS}.otherCost.insurance`,
  '4380': `${IS}.otherCost.insurance`,
  '4390': `${IS}.otherCost.insurance`,
  '4830': `${IS}.deprAmort.fixAss.tan.other`,
  '4840': `${IS}.deprAmort.fixAss.otherIntan`,
  '4950': `${IS}.otherCost.legalConsulting`,
  '4957': `${IS}.otherCost.legalConsulting`,
  '4970': `${IS}.otherCost.miscellaneous`,
  '8125': `${SALES}.taxExemptUStG4_1b`,
  '8300': `${SALES}.reducedRateVAT`,
  '8400': `${SALES}.generalRateVAT`,
};

const zwischen = (n: number, von: number, bis: number) => n >= von && n <= bis;

/** Vorschlag für die Taxonomie-Position eines Kontos: feste Tabelle, sonst SKR03-Bereich; null = Benutzer ordnet zu. */
export function taxonomieVorschlag(nummer: string, typ: KontoTyp): string | null {
  if (nummer === '9990') return null;
  const fest = EINZEL[nummer];
  if (fest) return fest;
  const n = Number(nummer);
  if (typ === 'steuer') return 'bs.ass.currAss.receiv.other.vat';
  if (typ === 'eigenkapital_ergebnis') return zwischen(n, 860, 869) ? 'bs.eqLiab.equity.retainedEarnings' : null;
  if (typ === 'aktiv') {
    if (zwischen(n, 1, 99)) return 'bs.ass.fixAss.intan.concessionBrands.other';
    if (zwischen(n, 400, 499)) return 'bs.ass.fixAss.tan.otherEquipm.otherbga';
    if (zwischen(n, 1000, 1099)) return 'bs.ass.currAss.cashEquiv.cash';
    if (zwischen(n, 1100, 1399)) return 'bs.ass.currAss.cashEquiv.bank';
    if (zwischen(n, 1400, 1499)) return 'bs.ass.currAss.receiv.trade.other';
    if (zwischen(n, 1500, 1599)) return 'bs.ass.currAss.receiv.other.other';
    return null;
  }
  if (typ === 'passiv') {
    if (zwischen(n, 800, 809)) return 'bs.eqLiab.equity.subscribed.corp';
    if (zwischen(n, 840, 849)) return 'bs.eqLiab.equity.capRes';
    if (zwischen(n, 950, 959)) return 'bs.eqLiab.accruals.tax.kst';
    if (zwischen(n, 1600, 1699)) return 'bs.eqLiab.liab.trade.genOther';
    if (zwischen(n, 1700, 1769)) return 'bs.eqLiab.liab.other.other';
    return null;
  }
  if (typ === 'ertrag') {
    if (zwischen(n, 8100, 8199)) return `${SALES}.taxExemptOther`;
    if (zwischen(n, 8300, 8399)) return `${SALES}.reducedRateVAT`;
    if (zwischen(n, 8000, 8999)) return `${SALES}.generalRateVAT`;
    if (zwischen(n, 2700, 2799)) return `${IS}.otherOpRevenue.miscellaneous`;
    return null;
  }
  if (typ === 'aufwand') {
    if (zwischen(n, 2200, 2207) || zwischen(n, 2209, 2289)) return 'is.netIncome.tax.kst';
    if (n === 2208) return 'is.netIncome.tax.soli';
    // Abschreibungen erst ab 4820 wie in der GuV-Gliederung; 4806 (Wartung Hard-/Software) ist sonstiger Aufwand.
    if (zwischen(n, 4820, 4899)) return `${IS}.deprAmort.fixAss.tan.other`;
    if (zwischen(n, 4340, 4359)) return 'is.netIncome.otherTaxes';
    if (zwischen(n, 4100, 4199) || zwischen(n, 3000, 3999)) return null;
    if (zwischen(n, 2000, 4999)) return `${IS}.otherCost.miscellaneous`;
    return null;
  }
  return null;
}
