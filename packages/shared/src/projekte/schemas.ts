import { z } from 'zod';
import type { Cent } from '../geld';
import { IsoDatumSchema } from '../schemas';
import { KATEGORIE_SCHLUESSEL, type Kategorie } from './kategorien';

export interface AfaUmhaengenErgebnis { umgehaengt: number; ohneTreffer: string[] }

export const ProjektStatusSchema = z.enum(['aktiv', 'ruhend', 'beendet']);
export type ProjektStatus = z.infer<typeof ProjektStatusSchema>;

export const ProjektEingabeSchema = z
  .object({
    name: z.string().trim().min(1, 'Name fehlt').max(100),
    kuerzel: z.string().trim().min(1, 'Kürzel fehlt').max(6, 'Höchstens 6 Zeichen'),
    ton: z.number().int().min(1).max(4).default(1),
    beschreibung: z.string().trim().max(2000).default(''),
    status: ProjektStatusSchema.default('aktiv'),
    startDatum: IsoDatumSchema,
    endeDatum: IsoDatumSchema.nullable().default(null),
  })
  .refine((p) => p.endeDatum === null || p.endeDatum >= p.startDatum, { path: ['endeDatum'], message: 'Ende liegt vor dem Start' });
export type ProjektEingabe = z.input<typeof ProjektEingabeSchema>;
export type Projekt = z.output<typeof ProjektEingabeSchema> & { id: number };

export const ProjektZuordnungSchema = z.object({ projektId: z.number().int().nullable() });
export const SammelZuordnungSchema = z.object({ buchungIds: z.array(z.number().int()).min(1, 'Keine Buchung gewählt').max(5000), projektId: z.number().int().nullable() });
export type SammelZuordnung = z.infer<typeof SammelZuordnungSchema>;
export interface SammelErgebnis { zugeordnet: number; unveraendert: number; ohneErfolgskonto: number }

export const KontoKategorieSchema = z.object({ kategorie: z.enum(KATEGORIE_SCHLUESSEL).nullable() });
export interface KontoKategorieZeile { konto: string; name: string; typ: 'aufwand' | 'ertrag'; standard: Kategorie; kategorie: Kategorie; ueberschrieben: boolean }

export const ProjektEinstellungSchema = z.object({ umlageStartjahr: z.number().int().min(2000).max(2100) });
export type ProjektEinstellung = z.infer<typeof ProjektEinstellungSchema>;

export const AuswertungModusSchema = z.enum(['jahr', 'kumuliert']);
export type AuswertungModus = z.infer<typeof AuswertungModusSchema>;

export interface ProjektZeile {
  projektId: number;
  name: string;
  kuerzel: string;
  ton: number;
  status: ProjektStatus;
  umsatzCent: Cent;
  direkteKostenCent: Cent;
  deckungsbeitragCent: Cent;
  /** Jahresschlüssel (0–1); im kumulierten Modus null. */
  schluessel: number | null;
  /** Anteil an allen umgelegten Gemeinkosten des Zeitraums. */
  umlageAnteil: number;
  umlageCent: Cent;
  ergebnisCent: Cent;
  /** Ergebnis in % vom Umsatz, eine Nachkommastelle; null bei Umsatz ≤ 0. */
  margeProzent: number | null;
  vorjahr: { umsatzCent: Cent; ergebnisCent: Cent } | null;
}

export type ProjektHinweis =
  | { art: 'umsatz_ohne_projekt'; jahr: number; cent: Cent }
  | { art: 'vorlaeufig'; jahr: number }
  | { art: 'afa_abweichung'; jahr: number; projektId: number; gebuchtCent: Cent; sollCent: Cent };

export interface ProjektVergleich {
  jahr: number;
  modus: AuswertungModus;
  startjahr: number;
  vorlaeufig: boolean;
  projekte: ProjektZeile[];
  nichtVerteiltCent: Cent;
  /** Vorzeichen wie Werte der Projektrechnung: Aufwand negativ. */
  ertragsteuerCent: Cent;
  jahresergebnisCent: Cent;
  hinweise: ProjektHinweis[];
}

export interface ProjektMonat { monat: string; einnahmenCent: Cent; ausgabenCent: Cent; umlageCent: Cent; ergebnisCent: Cent; kumuliertCent: Cent }
export interface ProjektKategorieZeile { kategorie: Kategorie; name: string; direktCent: Cent; umlageCent: Cent; vorjahrCent: Cent | null; anteilUmsatz: number | null }
export interface ProjektAnlageZeile { anlageId: number; bezeichnung: string; anschaffungDatum: string; anschaffungCent: Cent; afaJahrCent: Cent; buchwertEndeCent: Cent; abgangDatum: string | null }

export interface ProjektDetail {
  projekt: Projekt;
  jahr: number;
  modus: AuswertungModus;
  vorlaeufig: boolean;
  jahrZeile: ProjektZeile;
  kumuliertZeile: ProjektZeile;
  monate: ProjektMonat[];
  kategorien: ProjektKategorieZeile[];
  anlagen: ProjektAnlageZeile[];
  hinweise: ProjektHinweis[];
}
