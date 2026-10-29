import { ELSTER_HINWEIS, elsterTabelle, euroVoll, felderAus, type FeldEintrag, type UstWerte } from '../elster/index';
import type { ElsterFeldSchluessel } from '../elster/typen';
import { formatEuro, type Cent } from '../geld';
import type { UstvaAbweichung, UstvaHilfe, UstvaZeitraum } from './typen';
import { zeitraumName } from './zeitraum';

/** Felder der Voranmeldung in der Reihenfolge des Vordrucks. */
export const USTVA_FELDER = [
  'ustva.umsatz19', 'ustva.umsatz7', 'ustva.igLieferung', 'ustva.igErwerb19', 'ustva.rcEu', 'ustva.rcEuSteuer', 'ustva.rcDritt', 'ustva.rcDrittSteuer',
  'ustva.vorsteuer', 'ustva.vorsteuerIgErwerb', 'ustva.vorsteuer13b', 'ustva.svzAbzug', 'ustva.verbleibend',
] as const satisfies readonly ElsterFeldSchluessel[];

/** Steuer, wie ELSTER sie aus der Bemessungsgrundlage in vollen Euro rechnet (cent-genau, weil volle Euro × Prozent). */
const steuerElster = (bmg: Cent, satz: number): Cent => (euroVoll(bmg) * satz) / 100;

function eintraege(w: UstWerte, svzAbzugCent: Cent): { liste: FeldEintrag[]; kz83Cent: Cent } {
  const kontrolle = (bmg: Cent, satz: number, gebucht: Cent) => `gebucht ${formatEuro(gebucht)}; ELSTER rechnet ${satz} % aus ${formatEuro(euroVoll(bmg))} = ${formatEuro(steuerElster(bmg, satz))}`;
  const umsatzsteuer = steuerElster(w.umsatz19Cent, 19) + steuerElster(w.umsatz7Cent, 7) + steuerElster(w.igErwerbCent, 19) + w.rcEuSteuerGebuchtCent + w.rcDrittSteuerGebuchtCent;
  const vorsteuer = w.vorsteuerCent + w.vorsteuerIgCent + w.vorsteuer13bCent;
  const kz83Cent = umsatzsteuer - vorsteuer - svzAbzugCent;
  const abzug = svzAbzugCent ? ` − Sondervorauszahlung ${formatEuro(svzAbzugCent)}` : '';
  return {
    kz83Cent,
    liste: [
      ['ustva.umsatz19', w.umsatz19Cent, `Netto-Zeilen mit Steuerschlüssel UST19; bei Ist-Versteuerung zusätzlich die Nettoanteile der im Zeitraum eingegangenen Zahlungen auf Rechnungen; ${kontrolle(w.umsatz19Cent, 19, w.ust19GebuchtCent)}`, true],
      ['ustva.umsatz7', w.umsatz7Cent, `Netto-Zeilen mit Steuerschlüssel UST7; bei Ist-Versteuerung zusätzlich die Nettoanteile der im Zeitraum eingegangenen Zahlungen auf Rechnungen; ${kontrolle(w.umsatz7Cent, 7, w.ust7GebuchtCent)}`, false],
      ['ustva.igLieferung', w.freiCent, 'Netto-Zeilen mit Steuerschlüssel FREI', false],
      ['ustva.igErwerb19', w.igErwerbCent, `Netto-Zeilen mit Steuerschlüssel IGE19; ${kontrolle(w.igErwerbCent, 19, w.igErwerbSteuerCent)}`, false],
      ['ustva.rcEu', w.rcEuCent, 'Netto-Zeilen mit Steuerschlüssel RC19_EU (§ 13b Abs. 1 UStG)', false],
      ['ustva.rcEuSteuer', w.rcEuSteuerGebuchtCent, 'gebuchte Steuer auf 1787 zu RC19_EU', false],
      ['ustva.rcDritt', w.rcDrittCent, 'Netto-Zeilen mit Steuerschlüssel RC19_DRITT (§ 13b Abs. 2 Nr. 1 UStG)', false],
      ['ustva.rcDrittSteuer', w.rcDrittSteuerGebuchtCent, 'gebuchte Steuer auf 1787 zu RC19_DRITT', false],
      ['ustva.vorsteuer', w.vorsteuerCent, 'Soll-Bewegung auf 1571, 1575 und 1576', false],
      ['ustva.vorsteuerIgErwerb', w.vorsteuerIgCent, 'Soll-Bewegung auf 1574', false],
      ['ustva.vorsteuer13b', w.vorsteuer13bCent, 'Soll-Bewegung auf 1577', false],
      ['ustva.svzAbzug', svzAbzugCent, 'festgesetzte Sondervorauszahlung laut Einstellung (gezahlt auf 1781)', false],
      ['ustva.verbleibend', kz83Cent, `Umsatzsteuer ${formatEuro(umsatzsteuer)} (wie ELSTER aus vollen Euro) − Vorsteuer ${formatEuro(vorsteuer)}${abzug}`, true],
    ],
  };
}

/** Schnappschuss-Kennzahlen: Kz → Cent in ELSTER-Genauigkeit, nur Werte ≠ 0, Kz 83 immer. */
export function ustvaKennzahlen(jahr: number, w: UstWerte, svzAbzugCent: Cent): Record<string, Cent> {
  const { tabelle } = elsterTabelle(jahr);
  const k: Record<string, Cent> = {};
  for (const [schluessel, wert] of eintraege(w, svzAbzugCent).liste) {
    const z = tabelle[schluessel];
    const genau = z.format === 'euro' ? euroVoll(wert) : wert;
    if (z.kennzahl && (genau !== 0 || schluessel === 'ustva.verbleibend')) k[z.kennzahl] = genau;
  }
  return k;
}

export function ausfuellhilfeUstva(jahr: number, zeitraum: UstvaZeitraum, w: UstWerte, svzAbzugCent: Cent): UstvaHilfe {
  const { liste, kz83Cent } = eintraege(w, svzAbzugCent);
  const { felder, tabellenJahr, warnungen } = felderAus(jahr, liste);
  return {
    art: 'ustva', jahr, zeitraum, tabellenJahr, felder, warnungen, hinweis: ELSTER_HINWEIS, kz83Cent,
    einstieg: `Mein ELSTER › Formulare & Leistungen › Alle Formulare › Umsatzsteuer › Umsatzsteuer-Voranmeldung ${jahr}; Zeitraum „${zeitraumName(zeitraum)}“ wählen. Bei einer Berichtigung „Berichtigte Anmeldung“ (Kz 10) ankreuzen.`,
    kennzahlen: ustvaKennzahlen(jahr, w, svzAbzugCent),
  };
}

/** Kennzahlen, deren übermittelter Wert vom aktuellen abweicht, in der Reihenfolge des Vordrucks. */
export function ustvaAbweichungen(jahr: number, uebermittelt: Record<string, Cent>, aktuell: Record<string, Cent>): UstvaAbweichung[] {
  const { tabelle } = elsterTabelle(jahr);
  return USTVA_FELDER.flatMap((s) => {
    const kz = tabelle[s].kennzahl;
    if (!kz) return [];
    const a = { kennzahl: kz, bezeichnung: tabelle[s].bezeichnung, uebermitteltCent: uebermittelt[kz] ?? 0, aktuellCent: aktuell[kz] ?? 0 };
    return a.uebermitteltCent === a.aktuellCent ? [] : [a];
  });
}
