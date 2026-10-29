import { z } from 'zod';
import type { AusfuellFeld, Ausfuellhilfe } from '../elster/typen';
import type { Cent } from '../geld';
import { CentSchema, IsoDatumSchema } from '../schemas';

export const USTVA_ZEITRAUM_ARTEN = ['monat', 'quartal', 'keine'] as const;
export type UstvaZeitraumArt = (typeof USTVA_ZEITRAUM_ARTEN)[number];
export const USTVA_ART_NAMEN: Record<UstvaZeitraumArt, string> = { monat: 'monatlich', quartal: 'vierteljährlich', keine: 'keine (befreit)' };

/** Zeitraum-Schlüssel wie bei ELSTER: Monate 01–12, Quartale 41–44. */
export const USTVA_MONATE = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'] as const;
export const USTVA_QUARTALE = ['41', '42', '43', '44'] as const;
export const USTVA_ZEITRAEUME = [...USTVA_MONATE, ...USTVA_QUARTALE] as const;
export type UstvaZeitraum = (typeof USTVA_ZEITRAEUME)[number];

export const UstvaEinstellungSchema = z.object({
  zeitraum: z.enum(USTVA_ZEITRAUM_ARTEN),
  dauerfrist: z.boolean(),
  /** Festgesetzte Sondervorauszahlung (1/11); nur bei monatlicher Abgabe mit Dauerfristverlängerung wirksam. */
  svzCent: CentSchema.nonnegative().nullable(),
});
export type UstvaEinstellung = z.infer<typeof UstvaEinstellungSchema>;

export const UstvaAbgabeEingabeSchema = z.object({
  uebermitteltAm: IsoDatumSchema,
  notiz: z.string().trim().max(200).default(''),
});
export type UstvaAbgabeEingabe = z.infer<typeof UstvaAbgabeEingabeSchema>;

export type UstvaStatus = 'laufend' | 'offen' | 'ueberfaellig' | 'uebermittelt' | 'abweichend';

export interface UstvaVorschlag { art: UstvaZeitraumArt; begruendung: string }

export interface UstvaAbweichung { kennzahl: string; bezeichnung: string; uebermitteltCent: Cent; aktuellCent: Cent }

/** Ausfüllhilfe eines Zeitraums; kennzahlen ist der Schnappschuss (Kz → Cent in ELSTER-Genauigkeit, nur Werte ≠ 0, Kz 83 immer). */
export interface UstvaHilfe extends Omit<Ausfuellhilfe, 'art' | 'felder'> {
  art: 'ustva';
  zeitraum: UstvaZeitraum;
  felder: AusfuellFeld[];
  kennzahlen: Record<string, Cent>;
  kz83Cent: Cent;
}

export interface UstvaAbgabe {
  jahr: number;
  zeitraum: UstvaZeitraum;
  /** 1 = erstmalige Anmeldung, ab 2 = berichtigte Anmeldung. */
  version: number;
  uebermitteltAm: string;
  kennzahlen: Record<string, Cent>;
  kz83Cent: Cent;
  notiz: string;
  erstelltAm: string;
}

export interface UstvaZeitraumZeile {
  zeitraum: UstvaZeitraum;
  name: string;
  von: string;
  bis: string;
  faelligAm: string;
  status: UstvaStatus;
  kz83Cent: Cent;
  /** Datum und Version der höchsten Übermittlung. */
  uebermitteltAm: string | null;
  version: number | null;
}

export interface UstvaAbgleichKennzahl { kennzahl: string; bezeichnung: string; uebermitteltCent: Cent; jahrCent: Cent }

export interface UstvaAbgleich {
  /** Zeiträume ohne Übermittlung. */
  fehlend: UstvaZeitraum[];
  /** Summe der Schnappschüsse gegen die Jahreswerte; nur abweichende Kennzahlen, leer solange Zeiträume fehlen. */
  kennzahlen: UstvaAbgleichKennzahl[];
  vorauszahlungssollCent: Cent;
  vorauszahlungssollQuelle: 'ustva' | 'konten';
  /** Soll minus Haben auf 1780 und 1781 im Jahr. */
  gezahltCent: Cent;
  offenCent: Cent;
  /** Saldo 1790 zum 31.12. ohne die Verrechnungsbuchung des Jahres (Soll positiv). */
  altbestand1790Cent: Cent;
}

export interface UstvaJahresuebersicht {
  jahr: number;
  einstellung: UstvaEinstellung | null;
  /** Einstellung zum Vorbelegen: gespeicherte, sonst die des Vorjahres ohne Sondervorauszahlung, sonst der Vorschlag. */
  vorgabe: UstvaEinstellung;
  vorschlag: UstvaVorschlag;
  vorjahresSteuerCent: Cent | null;
  svzVorschlagCent: Cent | null;
  zeitraeume: UstvaZeitraumZeile[];
  abgleich: UstvaAbgleich | null;
  warnungen: string[];
}

export interface UstvaDetail {
  hilfe: UstvaHilfe;
  status: UstvaStatus;
  faelligAm: string;
  abgaben: UstvaAbgabe[];
  abweichungen: UstvaAbweichung[];
}
