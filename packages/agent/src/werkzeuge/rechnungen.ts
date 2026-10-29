import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { BuchhaltungsPort } from '../port';
import { ausfuehren } from './ergebnis';
import { DatumZ } from './schemas';

const NUR_LESEN = { annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } } as const;
const SCHREIBT = { annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false } } as const;

const PositionZ = z.object({
  text: z.string().min(1),
  mengeMilli: z.number().int().positive().describe('Menge in Tausendsteln: 1 Stück = 1000, 2,5 Stunden = 2500'),
  einheit: z.enum(['C62', 'H87', 'HUR', 'DAY', 'MON', 'LS', 'KGM', 'MTR', 'LTR']).default('C62'),
  preisCent: z.number().int().describe('Einzelpreis in Cent, netto oder brutto je nach preisart'),
  steuersatz: z.union([z.literal(19), z.literal(7), z.literal(0)]),
  befreiungsgrund: z.string().default('').describe('Pflicht bei steuersatz 0, sonst leer'),
  erloeskonto: z.string().regex(/^\d{4}$/).describe('Erlöskonto, meist 8400 (19 %) oder 8300 (7 %)'),
  artikelId: z.number().int().nullable().default(null),
});
// Felder ohne Standardwert: beim Ändern bedeutet „weggelassen“ unverändert (der Port ergänzt den Stand des Entwurfs),
// beim Anlegen setzt der Server die Standardwerte.
const EntwurfObjektZ = z.object({
  kundeId: z.number().int(),
  betreff: z.string().optional(),
  rechnungsdatum: DatumZ,
  leistungVon: DatumZ,
  leistungBis: DatumZ.nullable().optional(),
  preisart: z.enum(['netto', 'brutto']),
  format: z.enum(['zugferd', 'xrechnung', 'pdf']).nullable().optional().describe('Weglassen: Format des Kunden'),
  kaeuferreferenz: z.string().nullable().optional().describe('Leitweg-ID oder Bestellnummer des Käufers'),
  kopftext: z.string().optional(),
  fusstext: z.string().nullable().optional().describe('null: Standardtext aus den Einstellungen'),
  zahlungstext: z.string().nullable().optional().describe('null: Standardtext aus den Einstellungen'),
  positionen: z.array(PositionZ).min(1),
});
export const EntwurfAnlegenZ = { eingabe: EntwurfObjektZ };
export const EntwurfAendernZ = { id: z.number().int(), eingabe: EntwurfObjektZ.partial() };
export const KundeAnlegenZ = {
  eingabe: z.object({ typ: z.enum(['unternehmen', 'privat']), name: z.string().min(1), strasse: z.string().default(''), hausnummer: z.string().default(''), plz: z.string().default(''), ort: z.string().default(''), email: z.string().default(''), ustId: z.string().default('') }),
};

/** Rechnungen lesen und Entwürfe anlegen; Festschreiben, Zahlungen, Storno und Mahnungen gibt es hier bewusst nicht. */
export function rechnungsTools(port: BuchhaltungsPort) {
  return [
    tool('rechnungen_liste', 'Ausgangsrechnungen mit Zahlstatus, offenem Betrag und Überfälligkeit.', {
      status: z.enum(['entwurf', 'offen', 'ueberfaellig', 'bezahlt', 'storniert']).optional(),
      kundeId: z.number().int().optional(),
    }, async (f) => ausfuehren('rechnungen_liste', () => port.rechnungen(f)), NUR_LESEN),
    tool('rechnung_lesen', 'Eine Rechnung mit Positionen, Zahlungen und Mahnungen.', { id: z.number().int() }, async ({ id }) => ausfuehren('rechnung_lesen', () => port.rechnung(id)), NUR_LESEN),
    tool('offene_posten', 'Offene Posten (Forderungen und Guthaben) zu einem Stichtag, Standard heute.', { stichtag: DatumZ.optional() }, async ({ stichtag }) => ausfuehren('offene_posten', () => port.offenePosten(stichtag)), NUR_LESEN),
    tool('kunden_liste', 'Aktive Kunden mit Nummer, Anschrift und Rechnungsformat.', {}, async () => ausfuehren('kunden_liste', () => port.kunden()), NUR_LESEN),
    tool('artikel_liste', 'Aktive Artikel mit Preis, Steuersatz und Erlöskonto.', {}, async () => ausfuehren('artikel_liste', () => port.artikel()), NUR_LESEN),
    tool('rechnung_entwurf_anlegen', 'Legt einen Rechnungsentwurf an. Bei steuersatz 0 ist ein befreiungsgrund nötig. Festschreiben macht der Benutzer selbst auf der Seite Rechnungen.', EntwurfAnlegenZ, async ({ eingabe }) => ausfuehren('rechnung_entwurf_anlegen', () => port.rechnungEntwurfAnlegen(eingabe)), SCHREIBT),
    tool('rechnung_entwurf_aendern', 'Ändert einen Rechnungsentwurf (nur Entwürfe). Nur übergebene Felder ändern sich, weggelassene bleiben unverändert (auch Kopf-, Fuß- und Zahlungstext); positionen ersetzt alle Positionen. Bei steuersatz 0 ist ein befreiungsgrund nötig.', EntwurfAendernZ, async ({ id, eingabe }) => ausfuehren('rechnung_entwurf_aendern', () => port.rechnungEntwurfAendern(id, eingabe)), SCHREIBT),
    tool('kunde_anlegen', 'Legt einen Kunden an. Vorher kunden_liste prüfen, damit kein Kunde doppelt entsteht.', KundeAnlegenZ, async ({ eingabe }) => ausfuehren('kunde_anlegen', () => port.kundeAnlegen(eingabe)), SCHREIBT),
  ];
}
