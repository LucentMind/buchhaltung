import type { Buchung, SteuerschluesselCode } from '@buchhaltung/shared';

const FINANZKONTEN = ['1000', '1200', '1360'];
const ABSCHLUSS_SCHRITTE = ['afa', 'ust', 'rueckstellung', 'ergebnis', 'verwendung'];

/** Einfach = kein Storno, genau eine Finanzkonto-Zeile und genau eine Nicht-Steuer-Zeile daneben. */
export function istEinfach(b: Buchung): boolean {
  if (b.stornoFuerId !== null) return false;
  const finanz = b.zeilen.filter((z) => FINANZKONTEN.includes(z.konto));
  if (finanz.length !== 1) return false;
  const sach = b.zeilen.filter((z) => !z.erzeugtDurchSteuer && z !== finanz[0]);
  return sach.length === 1;
}

/** Abschlussbuchungen und die Übernahme-Buchungen migrierter Jahre werden nur über den Abschlussablauf ersetzt. */
export function istAbschlussbuchung(b: Buchung): boolean {
  return b.herkunft === 'abschluss' || ABSCHLUSS_SCHRITTE.includes(b.abschlussSchritt ?? '');
}

/** Betrag einer Buchung für Listen: Summe der Soll-Zeilen ohne die automatisch erzeugten Steuerzeilen. */
export function buchungsBetrag(b: Buchung): number {
  return b.zeilen.filter((z) => z.seite === 'soll' && !z.erzeugtDurchSteuer).reduce((s, z) => s + z.betragCent, 0);
}

/** Startwerte einer neuen Buchung (aus `?neu=1&…` oder vom Belegeingang); Finanzkonto und Steuerschlüssel nur programmatisch, nicht über die URL. */
export interface BuchungVorbelegung { datum?: string; text?: string; betrag?: string; richtung?: 'ausgabe' | 'einnahme'; gegenkonto?: string; finanzkonto?: string; steuerschluessel?: SteuerschluesselCode }
export const VORBELEGUNG_PARAMETER = ['datum', 'text', 'betrag', 'richtung', 'gegenkonto'] as const;

export function vorbelegungAusUrl(p: URLSearchParams): BuchungVorbelegung | null {
  const v: BuchungVorbelegung = {};
  const datum = p.get('datum');
  if (datum && /^\d{4}-\d{2}-\d{2}$/.test(datum)) v.datum = datum;
  const text = p.get('text');
  if (text) v.text = text.slice(0, 200);
  const betrag = p.get('betrag');
  if (betrag && /^\d+(,\d{1,2})?$/.test(betrag)) v.betrag = betrag;
  const richtung = p.get('richtung');
  if (richtung === 'ausgabe' || richtung === 'einnahme') v.richtung = richtung;
  const gegenkonto = p.get('gegenkonto');
  if (gegenkonto && /^\d{4}$/.test(gegenkonto)) v.gegenkonto = gegenkonto;
  return Object.keys(v).length > 0 ? v : null;
}

export function vorbelegungsUrl(pfad: string, suche: string, v: BuchungVorbelegung): string {
  const p = new URLSearchParams(suche);
  p.set('neu', '1');
  for (const k of VORBELEGUNG_PARAMETER) {
    const w = v[k];
    if (w) p.set(k, w);
  }
  return `${pfad}?${p.toString()}`;
}
