import { ENTGELT_KONTO, type BelegKandidat, type BelegStufe, type Buchung } from '@buchhaltung/shared';
import { ABSCHLUSS_SCHRITTE } from './buchungen';

export interface ZuordnungBeleg { id: number; datum: string | null; betragCent: number | null; aussteller: string | null; rechnungsnummer: string | null }
export interface ZuordnungBuchung {
  id: number;
  belegnummer: string;
  datum: string;
  text: string;
  notiz: string | null;
  jahr: number;
  /** Beträge, mit denen ein Beleg übereinstimmen kann. */
  betraege: { cent: number; ohneEntgelt: boolean }[];
  hatBeleg: boolean;
  jahrGesperrt: boolean;
}
export interface Zuordnung { stufe: BelegStufe | null; kandidaten: BelegKandidat[] }

/** Buchungsdatum minus Belegdatum in Tagen: −10 (Rechnung nach Kartenzahlung) bis +45 (Zahlungsziel). */
export const TAGE_VORHER = 10;
export const TAGE_NACHHER = 45;
const MAX_KANDIDATEN = 5;
/** SKR03 1000 bis 1399: Kasse, Bank, Geldtransit. */
const FINANZKONTO = /^1[0-3]\d\d$/;
/** Rechtsformen, Füllwörter und Kopfwörter von Belegen mit mindestens drei Zeichen; kürzere fallen ohnehin weg. */
const OHNE = new Set(['gmbh', 'mbh', 'ohg', 'gbr', 'ltd', 'inc', 'llc', 'corp', 'haftungsbeschraenkt', 'und', 'der', 'die', 'das', 'von', 'fuer', 'the', 'rechnung', 'invoice', 'quittung', 'beleg', 'gutschrift']);

export function normalisiere(s: string): string {
  return s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
}
const woerter = (s: string): string[] => [...new Set(normalisiere(s).split(' ').filter((w) => w.length >= 3 && !OHNE.has(w)))];
const kompakt = (s: string): string => normalisiere(s).replace(/ /g, '');
const tageZwischen = (von: string, bis: string): number => Math.round((Date.parse(`${bis}T00:00:00Z`) - Date.parse(`${von}T00:00:00Z`)) / 86_400_000);

function tageText(tage: number): string {
  if (tage === 0) return 'am selben Tag';
  const n = Math.abs(tage);
  return `${n} ${n === 1 ? 'Tag' : 'Tage'} ${tage > 0 ? 'später' : 'früher'}`;
}

/** Kandidat für die Zuordnung oder null (Abschlussbuchung, Storno, stornierte Buchung). */
export function buchungFuerZuordnung(b: Buchung, storniert: Set<number>, gesperrteJahre: Set<number>): ZuordnungBuchung | null {
  if (b.herkunft === 'abschluss' || ABSCHLUSS_SCHRITTE.has(b.abschlussSchritt ?? '') || b.stornoFuerId !== null || storniert.has(b.id)) return null;
  const echt = b.zeilen.filter((z) => !z.erzeugtDurchSteuer);
  const entgelt = echt.filter((z) => z.konto === ENTGELT_KONTO).reduce((s, z) => s + z.betragCent, 0);
  const finanz = echt.filter((z) => FINANZKONTO.test(z.konto));
  const betraege = finanz.length > 0
    ? finanz.flatMap((z) => [{ cent: z.betragCent, ohneEntgelt: false }, ...(entgelt > 0 && z.betragCent > entgelt ? [{ cent: z.betragCent - entgelt, ohneEntgelt: true }] : [])])
    : [{ cent: b.zeilen.filter((z) => z.seite === 'soll').reduce((s, z) => s + z.betragCent, 0), ohneEntgelt: false }];
  return { id: b.id, belegnummer: b.belegnummer, datum: b.datum, text: b.text, notiz: b.notiz, jahr: b.jahr, betraege, hatBeleg: (b.belege?.length ?? 0) > 0, jahrGesperrt: gesperrteJahre.has(b.jahr) };
}

interface Treffer { b: ZuordnungBuchung; tage: number; guete: number; gruende: string[] }

function stufeAus(treffer: Treffer[]): BelegStufe {
  const erster = treffer[0];
  if (!erster) return 'kein_treffer';
  if (treffer.filter((t) => t.guete === erster.guete).length > 1) return 'mehrdeutig';
  return erster.guete > 0 && !erster.b.hatBeleg ? 'sicher' : 'moeglich';
}

/** Stufe und Kandidaten je Beleg. Güte: 2 Rechnungsnummer, 1 Aussteller, 0 nur Betrag und Datum. */
export function ordneZu(belege: ZuordnungBeleg[], buchungen: ZuordnungBuchung[]): Map<number, Zuordnung> {
  const ergebnis = new Map<number, Zuordnung>();
  for (const beleg of belege) {
    if (beleg.datum === null || beleg.betragCent === null) {
      ergebnis.set(beleg.id, { stufe: null, kandidaten: [] });
      continue;
    }
    const namen = beleg.aussteller ? woerter(beleg.aussteller) : [];
    const nummer = beleg.rechnungsnummer ? kompakt(beleg.rechnungsnummer) : '';
    // Reine Ziffern erst ab fünf Stellen: „123“ träfe sonst Teile von IBAN, Datum oder Betrag.
    const nummerGueltig = nummer.length >= 3 && (nummer.length >= 5 || /[a-z]/.test(nummer));
    const treffer: Treffer[] = [];
    for (const b of buchungen) {
      const betrag = b.betraege.find((x) => x.cent === beleg.betragCent);
      if (!betrag) continue;
      const tage = tageZwischen(beleg.datum, b.datum);
      if (tage < -TAGE_VORHER || tage > TAGE_NACHHER) continue;
      const voll = `${b.text} ${b.notiz ?? ''}`;
      const textWoerter = new Set(normalisiere(voll).split(' '));
      const name = namen.find((w) => textWoerter.has(w)) ?? null;
      const nummerTreffer = nummerGueltig && kompakt(voll).includes(nummer);
      const gruende = [betrag.ohneEntgelt ? 'Betrag ohne Bankentgelt gleich' : 'Betrag gleich', tageText(tage)];
      if (nummerTreffer) gruende.push('Rechnungsnummer im Text');
      if (name) gruende.push(`‚${name}‘ im Text`);
      if (b.hatBeleg) gruende.push('hat schon einen Beleg');
      treffer.push({ b, tage, guete: nummerTreffer ? 2 : name ? 1 : 0, gruende });
    }
    treffer.sort((x, y) => y.guete - x.guete || Number(x.b.hatBeleg) - Number(y.b.hatBeleg) || Math.abs(x.tage) - Math.abs(y.tage) || x.b.id - y.b.id);
    ergebnis.set(beleg.id, {
      stufe: stufeAus(treffer),
      kandidaten: treffer.slice(0, MAX_KANDIDATEN).map((t) => ({
        buchungId: t.b.id, belegnummer: t.b.belegnummer, datum: t.b.datum, text: t.b.text, betragCent: beleg.betragCent!, jahr: t.b.jahr, jahrGesperrt: t.b.jahrGesperrt, hatBeleg: t.b.hatBeleg, gruende: t.gruende,
      })),
    });
  }
  // Zwei Belege „sicher“ auf dieselbe Buchung: keiner ist sicher.
  const sichereJeBuchung = new Map<number, number[]>();
  for (const [id, z] of ergebnis) {
    if (z.stufe !== 'sicher') continue;
    const k = z.kandidaten[0]!.buchungId;
    sichereJeBuchung.set(k, [...(sichereJeBuchung.get(k) ?? []), id]);
  }
  for (const ids of sichereJeBuchung.values()) if (ids.length > 1) for (const id of ids) ergebnis.get(id)!.stufe = 'mehrdeutig';
  return ergebnis;
}

/** Jüngere Id → ältere Id bei gleichem Aussteller und gleicher Rechnungsnummer oder gleichem Betrag und Datum. */
export function moeglicheDoppelte(belege: ZuordnungBeleg[]): Map<number, number> {
  const sortiert = [...belege].sort((a, b) => a.id - b.id);
  const doppelt = new Map<number, number>();
  for (let j = 1; j < sortiert.length; j++) {
    const neu = sortiert[j]!;
    if (!neu.aussteller) continue;
    for (let i = 0; i < j; i++) {
      const alt = sortiert[i]!;
      if (!alt.aussteller || normalisiere(alt.aussteller) !== normalisiere(neu.aussteller)) continue;
      const gleicheNummer = alt.rechnungsnummer !== null && neu.rechnungsnummer !== null && kompakt(alt.rechnungsnummer) === kompakt(neu.rechnungsnummer);
      const gleicheWerte = alt.datum !== null && alt.datum === neu.datum && alt.betragCent !== null && alt.betragCent === neu.betragCent;
      if (gleicheNummer || gleicheWerte) {
        doppelt.set(neu.id, alt.id);
        break;
      }
    }
  }
  return doppelt;
}
