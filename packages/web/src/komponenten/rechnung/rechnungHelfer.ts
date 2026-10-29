import { formatEuro, letzterTagImMonat, type RechnungEntwurf, type Zahlstatus } from '@buchhaltung/shared';
import { datumDe } from '../anzeige';

export const ZAHLSTATUS_TEXT: Record<Zahlstatus, string> = { entwurf: 'Entwurf', offen: 'offen', teilbezahlt: 'teilweise bezahlt', bezahlt: 'bezahlt', ausgebucht: 'ausgebucht', storniert: 'storniert' };

export function mailtoLink(r: { nummer: string; bruttoCent: number; faelligAm: string | null }, empfaenger: string, firma: string): string {
  const zahlung = r.faelligAm ? `Wir bitten um Überweisung von ${formatEuro(r.bruttoCent)} bis zum ${datumDe(r.faelligAm)}.` : `Der Rechnungsbetrag beträgt ${formatEuro(r.bruttoCent)}.`;
  const text = `Sehr geehrte Damen und Herren,\n\nanbei erhalten Sie unsere Rechnung ${r.nummer}. ${zahlung}\n\nMit freundlichen Grüßen\n${firma}`;
  return `mailto:${empfaenger}?subject=${encodeURIComponent(`Rechnung ${r.nummer}`)}&body=${encodeURIComponent(text)}`;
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
