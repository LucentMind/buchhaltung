import { formatEuro, type Buchung, type KontoTyp, type SteuerschluesselCode } from '@buchhaltung/shared';

/** ISO-Datum JJJJ-MM-TT als TT.MM.JJJJ. */
export const datumDe = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
/** ISO-Datum als TT.MM. (Listen innerhalb eines Geschäftsjahres). */
export const datumKurz = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/** Lokales Kalenderdatum (nicht UTC): kurz nach Mitternacht läge `toISOString()` sonst auf dem Vortag. */
export function heuteIso(jetzt: Date = new Date()): string {
  return `${jetzt.getFullYear()}-${String(jetzt.getMonth() + 1).padStart(2, '0')}-${String(jetzt.getDate()).padStart(2, '0')}`;
}

const tag = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
/** Ganze Tage von `von` bis `bis`; negativ, wenn `bis` vor `von` liegt. */
export const tageZwischen = (von: string, bis: string): number => Math.round((tag(bis) - tag(von)) / 86_400_000);

const MINUS = '\u2212';
/** Betrag ohne Währungszeichen mit typografischem Minus (Posten, Diagramme, Spalten mit „€“ im Kopf). */
export function zahl(cent: number): string {
  const text = formatEuro(Math.abs(cent)).replace(' €', '');
  return cent < 0 ? `${MINUS}${text}` : text;
}

/** Kontosaldo (Soll positiv, Haben negativ) mit S/H statt Vorzeichen. */
export function saldoSH(cent: number): string {
  if (cent === 0) return '0,00';
  return `${zahl(Math.abs(cent))} ${cent > 0 ? 'S' : 'H'}`;
}

export type Ton = 'fehler' | 'warnung' | 'ok' | 'neutral';

/** Status einer Frist in Worten; „warnung“ ab 14 Tagen vor Fälligkeit. */
export function fristStatus(f: { faelligAm: string; erledigtAm: string | null }, heute: string): { text: string; ton: Ton } {
  if (f.erledigtAm) return { text: `erledigt ${datumDe(f.erledigtAm)}`, ton: 'ok' };
  const tage = tageZwischen(heute, f.faelligAm);
  if (tage < 0) return { text: `${-tage} ${tage === -1 ? 'Tag' : 'Tage'} überfällig`, ton: 'fehler' };
  if (tage === 0) return { text: 'heute fällig', ton: 'warnung' };
  if (tage === 1) return { text: 'morgen fällig', ton: 'warnung' };
  return { text: `in ${tage} Tagen`, ton: tage <= 14 ? 'warnung' : 'neutral' };
}

export const MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
export const MONATE_LANG = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export const HERKUNFT_NAMEN: Record<Buchung['herkunft'], string> = {
  manuell: 'manuell',
  vorlage: 'aus Vorlage',
  bankimport: 'Bank-Import',
  abschluss: 'Abschluss',
  migration: 'Excel-Archiv',
};

export const KONTOTYP_NAMEN: Record<KontoTyp, string> = {
  aktiv: 'Aktivkonto',
  passiv: 'Passivkonto',
  aufwand: 'Aufwand',
  ertrag: 'Ertrag',
  steuer: 'Steuerkonto',
  eigenkapital_ergebnis: 'Eigenkapital/Ergebnis',
};

export const STEUER_KURZ: Record<SteuerschluesselCode, string> = {
  VST19: 'VSt 19 %',
  VST7: 'VSt 7 %',
  UST19: 'USt 19 %',
  UST7: 'USt 7 %',
  UST19_NF: 'USt 19 % nicht fällig',
  UST7_NF: 'USt 7 % nicht fällig',
  FREI: 'steuerfrei',
  KEIN: 'ohne Steuer',
  RC19_EU: '§ 13b EU',
  RC19_DRITT: '§ 13b Drittland',
  IGE19: 'ig. Erwerb',
};

const PROTOKOLL_AKTIONEN: Record<string, string> = {
  erstellt: 'Buchung erstellt',
  geaendert: 'Buchung geändert',
  geloescht: 'Buchung gelöscht',
  jahr_entsperrt: 'Geschäftsjahr entsperrt',
  jahr_abgeschlossen: 'Geschäftsjahr abgeschlossen',
};
export const protokollAktion = (aktion: string): string => PROTOKOLL_AKTIONEN[aktion] ?? aktion.replace(/_/g, ' ');

/** Betrag mit Vorzeichen für Ergebnisse und Veränderungen. */
export function mitVorzeichen(cent: number): string {
  const text = formatEuro(Math.abs(cent));
  return cent > 0 ? `+${text}` : cent < 0 ? `${MINUS}${text}` : text;
}
