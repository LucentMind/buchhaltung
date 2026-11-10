import { guvPosten } from '../gliederung';
import type { KontoTyp } from '../konten';

export const KATEGORIEN = [
  { schluessel: 'umsatz', name: 'Umsatz' },
  { schluessel: 'sonst_ertrag', name: 'Sonstige Erträge' },
  { schluessel: 'ware', name: 'Wareneinsatz' },
  { schluessel: 'fremdleistung', name: 'Fremdleistungen' },
  { schluessel: 'personal', name: 'Personal' },
  { schluessel: 'raum', name: 'Miete & Raum' },
  { schluessel: 'energie', name: 'Energie' },
  { schluessel: 'beitraege', name: 'Versicherungen, Beiträge & Abgaben' },
  { schluessel: 'fahrzeug', name: 'Fahrzeug' },
  { schluessel: 'werbung', name: 'Werbung' },
  { schluessel: 'reise', name: 'Reisen & Bewirtung' },
  { schluessel: 'software', name: 'Software, Lizenzen & Wartung' },
  { schluessel: 'afa', name: 'Abschreibungen' },
  { schluessel: 'buero', name: 'Büro & Porto' },
  { schluessel: 'kommunikation', name: 'Telefon & Internet' },
  { schluessel: 'fortbildung', name: 'Fortbildung & Fachliteratur' },
  { schluessel: 'beratung', name: 'Beratung, Buchhaltung & Abschluss' },
  { schluessel: 'bank', name: 'Bankgebühren' },
  { schluessel: 'steuern', name: 'Sonstige Steuern' },
  { schluessel: 'sonstiges', name: 'Sonstiges' },
] as const;

export type Kategorie = (typeof KATEGORIEN)[number]['schluessel'];
export const KATEGORIE_SCHLUESSEL = KATEGORIEN.map((k) => k.schluessel) as unknown as [Kategorie, ...Kategorie[]];
export const kategorieName = (k: Kategorie): string => KATEGORIEN.find((x) => x.schluessel === k)?.name ?? k;

// Einzelkonten vor Bereichen, Bereiche vor GuV-Posten; innerhalb der Bereiche gewinnt der erste Treffer.
const EINZELN: Record<string, Kategorie> = { '4806': 'software', '4964': 'software', '4910': 'buero', '4930': 'buero', '4970': 'bank' };
const BEREICHE: [number, number, Kategorie][] = [
  [3100, 3199, 'fremdleistung'], [3000, 3999, 'ware'], [4100, 4199, 'personal'], [4230, 4249, 'energie'], [4200, 4299, 'raum'],
  [4360, 4399, 'beitraege'], [4500, 4599, 'fahrzeug'], [4600, 4639, 'werbung'], [4640, 4679, 'reise'], [4820, 4899, 'afa'],
  [4920, 4929, 'kommunikation'], [4940, 4949, 'fortbildung'], [4950, 4959, 'beratung'],
];

/** Standard-Kategorie eines GuV-Kontos; null für Bilanzkonten und Ertragsteuern, die nicht in die Projektrechnung gehören. */
export function standardKategorie(konto: string, typ: KontoTyp): Kategorie | null {
  if (typ !== 'aufwand' && typ !== 'ertrag') return null;
  const posten = guvPosten({ konto, name: '', typ, saldoCent: 0 });
  if (posten === 'ERTRAGSTEUER') return null;
  if (typ === 'ertrag') return posten === 'UMSATZ' ? 'umsatz' : 'sonst_ertrag';
  const einzeln = EINZELN[konto];
  if (einzeln) return einzeln;
  const n = Number(konto);
  for (const [von, bis, k] of BEREICHE) if (n >= von && n <= bis) return k;
  if (posten === 'SONST_STEUER') return 'steuern';
  return 'sonstiges';
}

/** Kategorie mit Überschreibung aus `konto_kategorie`; Konten ohne Standard bleiben ohne Kategorie. */
export function kategorieVon(konto: string, typ: KontoTyp, ueberschrieben: Kategorie | null | undefined): Kategorie | null {
  const standard = standardKategorie(konto, typ);
  return standard === null ? null : (ueberschrieben ?? standard);
}
