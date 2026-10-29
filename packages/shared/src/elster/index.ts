import { formatEuro, type Cent } from '../geld';
import { mindestbesteuerungKstProzent } from '../steuern';
import { ELSTER_2024 } from './2024';
import { ELSTER_2025 } from './2025';
import type { AusfuellFeld, Ausfuellhilfe, ElsterArt, ElsterFeldSchluessel, ElsterFormat, ElsterTabelle } from './typen';

export * from './typen';

const TABELLEN: Record<number, ElsterTabelle> = { 2024: ELSTER_2024, 2025: ELSTER_2025 };

export const ELSTER_HINWEIS =
  'Diese Ausfüllhilfe ersetzt keine steuerliche Beratung. Zeilen ändern sich jährlich; als „ungeprüft“ markierte Zeilen in Mein ELSTER über die Bezeichnung suchen. „vergleichen“: ELSTER rechnet oder überträgt den Wert selbst. „nicht in ELSTER“: setzt das Finanzamt fest, zur Kontrolle des Bescheids.';

const EINSTIEG: Record<ElsterArt, (jahr: number) => string> = {
  ust: (jahr) => `Mein ELSTER › Von Unternehmern häufig verwendet › Umsatzsteuererklärung › Jahr ${jahr}. Daten aus der Vorjahreserklärung übernehmen, dann die Seiten unten der Reihe nach füllen.`,
  kst: (jahr) => `Mein ELSTER › Alle Formulare anzeigen › Körperschaftsteuererklärung (KSt 1) › Jahr ${jahr}. Anlagen GK, ZVE und Verluste über „Anlagen hinzufügen / entfernen“ aufnehmen; die Seiten stehen in der Navigation links.`,
  gewst: (jahr) => `Mein ELSTER › Von Unternehmern häufig verwendet › Gewerbesteuererklärung (GewSt 1 A) › Jahr ${jahr}. Hinzurechnungen (Seite 7) und Kürzungen (Seite 9) bleiben leer, die App erfasst keine.`,
};

export interface UstWerte {
  umsatz19Cent: Cent; umsatz7Cent: Cent; freiCent: Cent; igErwerbCent: Cent; igErwerbSteuerCent: Cent;
  /** Bemessungsgrundlagen der Netto-Zeilen mit RC19_EU (§ 13b Abs. 1) bzw. RC19_DRITT (§ 13b Abs. 2 Nr. 1). */
  rcEuCent: Cent; rcDrittCent: Cent;
  /** Tatsächlich gebuchte Steuer (Haben auf 1787) je Reverse-Charge-Schlüssel: Kz 847 bzw. Kz 853. */
  rcEuSteuerGebuchtCent: Cent; rcDrittSteuerGebuchtCent: Cent;
  /** Haben-Bewegung auf 1787 insgesamt (Umsatzsteuer-Summe). */
  rcSteuerGebuchtCent: Cent;
  ust19GebuchtCent: Cent; ust7GebuchtCent: Cent; vorsteuerCent: Cent; vorsteuerIgCent: Cent; vorsteuer13bCent: Cent; vorauszahlungenCent: Cent;
}

export interface KstWerte {
  ergebnisCent: Cent;
  /** Aufwand auf 2200 Körperschaftsteuer, 2208 Solidaritätszuschlag, 4320 Gewerbesteuer (nicht abziehbar). */
  kstCent: Cent; solzCent: Cent; gewstCent: Cent;
  steuerlichesErgebnisCent: Cent; vortragVorCent: Cent; verlustabzugCent: Cent; zvECent: Cent; vortragNeuCent: Cent;
}
export interface GewstWerte { steuerlichesErgebnisCent: Cent; vortragVorCent: Cent; verlustabzugCent: Cent; gewerbeertragCent: Cent; messbetragCent: Cent; vortragNeuCent: Cent }

/** Wert, wie er in ELSTER eingetippt wird: volle Euro (abgeschnitten) oder Euro mit Komma und zwei Nachkommastellen, ohne Tausenderpunkt. */
export function copyWert(cent: Cent, format: ElsterFormat): string {
  if (format === 'euro') return String(Math.trunc(cent / 100) || 0);
  const vz = cent < 0 ? '-' : '';
  const abs = Math.abs(cent);
  return `${vz}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

export function elsterTabelle(jahr: number): { tabelle: ElsterTabelle; tabellenJahr: number; warnung: string | null } {
  const jahre = Object.keys(TABELLEN).map(Number).sort((a, b) => a - b);
  const passend = [...jahre].reverse().find((j) => j <= jahr) ?? jahre[0]!;
  const warnung = passend === jahr ? null : `Für ${jahr} ist keine Zeilentabelle hinterlegt; verwendet wird die von ${passend}. Zeilen und Kennzahlen im Formular prüfen.`;
  return { tabelle: TABELLEN[passend]!, tabellenJahr: passend, warnung };
}

export interface ElsterSeite { formular: string; seite: string; felder: AusfuellFeld[] }

/** Felder je Seite in Mein ELSTER, in der Reihenfolge der Ausfüllhilfe (= Navigation in Mein ELSTER); Felder ohne Eingabe (info) stehen zuletzt. */
export function elsterSeiten(felder: AusfuellFeld[]): ElsterSeite[] {
  const seiten: ElsterSeite[] = [];
  for (const f of [...felder.filter((x) => x.aktion !== 'info'), ...felder.filter((x) => x.aktion === 'info')]) {
    const s = seiten.find((x) => x.formular === f.formular && x.seite === f.seite);
    if (s) s.felder.push(f);
    else seiten.push({ formular: f.formular, seite: f.seite, felder: [f] });
  }
  return seiten;
}

/** Auf volle Euro abgeschnitten, wie ELSTER Bemessungsgrundlagen erwartet. */
export const euroVoll = (cent: Cent): Cent => Math.trunc(cent / 100) * 100 || 0;

/** Eintrag einer Ausfüllhilfe: Feld, Wert, Herleitung, auch bei 0 anzeigen. */
export type FeldEintrag = [ElsterFeldSchluessel, Cent, string, boolean];

/** Felder aus der Zeilentabelle des Jahres; Werte 0 entfallen, außer das Feld ist als „immer“ markiert. */
export function felderAus(jahr: number, eintraege: FeldEintrag[]): { felder: AusfuellFeld[]; tabellenJahr: number; warnungen: string[] } {
  const { tabelle, tabellenJahr, warnung } = elsterTabelle(jahr);
  const felder: AusfuellFeld[] = eintraege
    .filter(([, wert, , immer]) => immer || wert !== 0)
    .map(([schluessel, wertCent, herleitung]) => {
      const z = tabelle[schluessel];
      return { ...z, schluessel, wertCent, copy: copyWert(wertCent, z.format), herleitung };
    });
  return { felder, tabellenJahr, warnungen: warnung ? [warnung] : [] };
}

function baue(art: ElsterArt, jahr: number, eintraege: FeldEintrag[]): Ausfuellhilfe {
  const { felder, tabellenJahr, warnungen } = felderAus(jahr, eintraege);
  return { art, jahr, tabellenJahr, einstieg: EINSTIEG[art](jahr), warnungen, felder, hinweis: ELSTER_HINWEIS };
}

/** Herkunft des Vorauszahlungssolls der Jahreserklärung (aus den Voranmeldungen oder den Konten). */
export interface VorauszahlungHerkunft { herleitung: string; warnung: string | null }

export function ausfuellhilfeUst(jahr: number, w: UstWerte, vorauszahlung?: VorauszahlungHerkunft): Ausfuellhilfe {
  const kontrolle = (bmg: Cent, satz: number, gebucht: Cent) =>
    `gebucht ${formatEuro(gebucht)}; ELSTER rechnet ${satz} % aus ${formatEuro(euroVoll(bmg)).replace(',00 €', ' €')} = ${formatEuro(Math.round((euroVoll(bmg) * satz) / 100))}`;
  const umsatzsteuer = w.ust19GebuchtCent + w.ust7GebuchtCent + w.igErwerbSteuerCent + w.rcSteuerGebuchtCent;
  // Kz 847/853 zeigen die je Schlüssel gebuchte Steuer (1787); BMG × 19 % dient nur der Kontrolle.
  const rcKontrolle = (code: string, bmg: Cent, gebucht: Cent) =>
    `gebucht auf 1787 für ${code}: ${formatEuro(gebucht)}; Kontrolle: 19 % aus ${formatEuro(bmg)} = ${formatEuro(Math.round((bmg * 19) / 100))}`;
  const vorsteuer = w.vorsteuerCent + w.vorsteuerIgCent + w.vorsteuer13bCent;
  const h = baue('ust', jahr, [
    ['ust.umsatz19', w.umsatz19Cent, `Netto-Zeilen mit Steuerschlüssel UST19 (Erlöse 19 %); bei Ist-Versteuerung zusätzlich die Nettoanteile der im Zeitraum eingegangenen Zahlungen auf Rechnungen; ${kontrolle(w.umsatz19Cent, 19, w.ust19GebuchtCent)}`, true],
    ['ust.umsatz7', w.umsatz7Cent, `Netto-Zeilen mit Steuerschlüssel UST7; bei Ist-Versteuerung zusätzlich die Nettoanteile der im Zeitraum eingegangenen Zahlungen auf Rechnungen; ${kontrolle(w.umsatz7Cent, 7, w.ust7GebuchtCent)}`, false],
    ['ust.igLieferung', w.freiCent, 'Netto-Zeilen mit Steuerschlüssel FREI (z. B. Konto 8125)', false],
    ['ust.igErwerb19', w.igErwerbCent, `Netto-Zeilen mit Steuerschlüssel IGE19; Steuer gebucht auf 1774: ${formatEuro(w.igErwerbSteuerCent)}`, false],
    ['ust.rc13b', w.rcEuCent, 'Netto-Zeilen mit Steuerschlüssel RC19_EU (Leistung aus EU-Land, § 13b Abs. 1 UStG)', false],
    ['ust.rc13bSteuer', w.rcEuSteuerGebuchtCent, rcKontrolle('RC19_EU', w.rcEuCent, w.rcEuSteuerGebuchtCent), false],
    ['ust.rc13bDritt', w.rcDrittCent, 'Netto-Zeilen mit Steuerschlüssel RC19_DRITT (Leistung aus Drittland, § 13b Abs. 2 Nr. 1 UStG)', false],
    ['ust.rc13bDrittSteuer', w.rcDrittSteuerGebuchtCent, rcKontrolle('RC19_DRITT', w.rcDrittCent, w.rcDrittSteuerGebuchtCent), false],
    ['ust.vorsteuer', w.vorsteuerCent, 'Soll-Bewegung auf 1571, 1575 und 1576 (ohne USt-Verrechnung des Abschlusses)', false],
    ['ust.vorsteuerIgErwerb', w.vorsteuerIgCent, 'Soll-Bewegung auf 1574', false],
    ['ust.vorsteuer13b', w.vorsteuer13bCent, 'Soll-Bewegung auf 1577', false],
    ['ust.vorauszahlungen', w.vorauszahlungenCent, vorauszahlung?.herleitung ?? 'Soll-Bewegung auf 1780 und 1781 (Vorauszahlungen und Sondervorauszahlung, ohne USt-Verrechnung des Abschlusses)', false],
    ['ust.verbleibend', umsatzsteuer - vorsteuer - w.vorauszahlungenCent, `Umsatzsteuer ${formatEuro(umsatzsteuer)} - Vorsteuer ${formatEuro(vorsteuer)} - Vorauszahlungen ${formatEuro(w.vorauszahlungenCent)}`, true],
  ]);
  if (vorauszahlung?.warnung) h.warnungen.push(vorauszahlung.warnung);
  return h;
}

export function ausfuellhilfeKst(jahr: number, w: KstWerte): Ausfuellhilfe {
  const verlust = w.steuerlichesErgebnisCent < 0 ? -w.steuerlichesErgebnisCent : 0;
  const ueberMillion = w.steuerlichesErgebnisCent > 100_000_000;
  return baue('kst', jahr, [
    ['kst.jahresergebnis', w.ergebnisCent, 'Jahresergebnis laut GuV (Erträge minus Aufwendungen, ohne Ergebnisbuchung); Handelsbilanz = Steuerbilanz', true],
    ['kst.kst', w.kstCent, 'Aufwand auf Konto 2200 Körperschaftsteuer (nicht abziehbar, § 10 Nr. 2 KStG)', false],
    ['kst.solz', w.solzCent, 'Aufwand auf Konto 2208 Solidaritätszuschlag (nicht abziehbar)', false],
    ['kst.gewst', w.gewstCent, 'Aufwand auf Konto 4320 Gewerbesteuer (nicht abziehbar, § 4 Abs. 5b EStG)', false],
    ['kst.einkuenfte', w.steuerlichesErgebnisCent, 'Jahresergebnis plus nicht abziehbare Steuern (Zeilen 11, 81, 82, 84)', true],
    ['kst.verlustvortragAnfang', w.vortragVorCent, 'Verlustvortrag zum Vorjahresende laut Steuerherleitung (Bescheid über den Verlustvortrag des Vorjahres)', false],
    ['kst.verlustNegativ', verlust, 'negativer Gesamtbetrag der Einkünfte, ohne Minuszeichen', false],
    ['kst.verlustabzug', w.verlustabzugCent, `Abzug nach § 10d EStG: höchstens der Verlustvortrag, bis 1 Mio. € voll${ueberMillion ? `; darüber ${mindestbesteuerungKstProzent(jahr)} % in Zeile 27` : ''}`, false],
    ['kst.verlustvortragEnde', w.vortragNeuCent, `Vortrag ${formatEuro(w.vortragVorCent)} minus Abzug ${formatEuro(w.verlustabzugCent)}${verlust > 0 ? ` plus Verlust ${formatEuro(verlust)}` : ''}`, true],
    ['kst.gesamtbetrag', w.steuerlichesErgebnisCent, 'gleich den Einkünften aus Gewerbebetrieb (keine weiteren Einkünfte)', true],
    ['kst.zvE', w.zvECent, 'Gesamtbetrag der Einkünfte minus Verlustabzug, abgerundet auf volle Euro, nicht negativ', true],
  ]);
}

export function ausfuellhilfeGewst(jahr: number, w: GewstWerte): Ausfuellhilfe {
  return baue('gewst', jahr, [
    ['gewst.gewinn', w.steuerlichesErgebnisCent, 'Steuerliches Ergebnis wie in der Körperschaftsteuererklärung (Anlage GK Zeile 300, vor Verlustabzug)', true],
    ['gewst.verlustvortragAnfang', w.vortragVorCent, 'Gewerbeverlust zum Vorjahresende laut Steuerherleitung (Bescheid über den Gewerbeverlust des Vorjahres)', false],
    ['gewst.verlustabzug', w.verlustabzugCent, `Abzug nach § 10a GewStG aus dem Gewerbeverlust ${formatEuro(w.vortragVorCent)}, bis 1 Mio. € voll, darüber 60 %`, true],
    ['gewst.gewerbeertrag', w.gewerbeertragCent, 'Gewinn minus Verlustabzug, abgerundet auf volle 100 €, nicht negativ', true],
    ['gewst.messbetrag', w.messbetragCent, 'Gewerbeertrag × 3,5 % (Kapitalgesellschaft, kein Freibetrag)', true],
    ['gewst.verlustvortragEnde', w.vortragNeuCent, 'verbleibender Gewerbeverlust zum 31.12.', true],
  ]);
}
