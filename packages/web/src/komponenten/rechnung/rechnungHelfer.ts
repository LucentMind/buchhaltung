import { formatEuro, letzterTagImMonat, parseBetrag, type RechnungEntwurf, type Zahlstatus } from '@buchhaltung/shared';
import { datumDe } from '../anzeige';

export const ZAHLSTATUS_TEXT: Record<Zahlstatus, string> = { entwurf: 'Entwurf', offen: 'offen', teilbezahlt: 'teilweise bezahlt', bezahlt: 'bezahlt', ausgebucht: 'ausgebucht', storniert: 'storniert' };

export function mailtoLink(r: { nummer: string; bruttoCent: number; faelligAm: string | null }, empfaenger: string, firma: string): string {
  const zahlung = r.faelligAm ? `Wir bitten um Überweisung von ${formatEuro(r.bruttoCent)} bis zum ${datumDe(r.faelligAm)}.` : `Der Rechnungsbetrag beträgt ${formatEuro(r.bruttoCent)}.`;
  const text = `Sehr geehrte Damen und Herren,\n\nanbei erhalten Sie unsere Rechnung ${r.nummer}. ${zahlung}\n\nMit freundlichen Grüßen\n${firma}`;
  return `mailto:${encodeURIComponent(empfaenger).replace('%40', '@')}?subject=${encodeURIComponent(`Rechnung ${r.nummer}`)}&body=${encodeURIComponent(text)}`;
}

export function ganzerMonat(iso: string): { von: string; bis: string } {
  const jahr = Number(iso.slice(0, 4));
  const monat = Number(iso.slice(5, 7));
  return { von: `${iso.slice(0, 7)}-01`, bis: `${iso.slice(0, 7)}-${String(letzterTagImMonat(jahr, monat)).padStart(2, '0')}` };
}

/** Standard: Leistung im Vormonat, wie bei monatlicher Abrechnung üblich. */
export function leererEntwurf(kundeId: number, heute: string): RechnungEntwurf {
  const d = new Date(`${heute.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  const vormonat = ganzerMonat(d.toISOString().slice(0, 10));
  return { kundeId, betreff: '', rechnungsdatum: heute, leistungVon: vormonat.von, leistungBis: vormonat.bis, preisart: 'netto', format: null, kaeuferreferenz: null, kopftext: '', fusstext: null, zahlungstext: null, positionen: [] };
}

export const mengeAnzeige = (milli: number): string => (milli / 1000).toLocaleString('de-DE', { maximumFractionDigits: 3 });

/**
 * Liest eine Menge in Tausendstel, mit derselben Heuristik wie `parseBetrag`: Mit Komma ist der Punkt Tausendertrenner;
 * ohne Komma gilt `x.yyy` mit genau drei Nachkommaziffern als Tausendergruppe („1.250“ = 1250), sonst ist der Punkt ein Dezimalpunkt („1.5“ = 1,5).
 * Nicht lesbare Eingaben und negative Mengen ergeben null.
 */
export function mengeLesen(eingabe: string): number | null {
  const s = eingabe.replace(/\s/g, '');
  let zahl: string;
  if (/^\d{1,3}(\.\d{3})*(,\d+)?$/.test(s) && s.includes(',')) zahl = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d+(,\d+)?$/.test(s)) zahl = s.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) zahl = s.replace(/\./g, '');
  else if (/^\d+(\.\d+)?$/.test(s)) zahl = s;
  else return null;
  return Math.round(Number(zahl) * 1000);
}

export const preisAnzeige = (cent: number): string => (cent / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Liest einen Betrag in Cent; nicht lesbare Eingaben ergeben null (für `ZahlFeld`). */
export const preisLesen = (text: string): number | null => {
  try { return parseBetrag(text); } catch { return null; }
};
