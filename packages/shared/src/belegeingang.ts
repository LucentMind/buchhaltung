import { z } from 'zod';
import { MODELLE, type Modell } from './agent';
import { CentSchema, IsoDatumSchema, type BelegInfo, type BelegMime } from './schemas';
import type { SteuerschluesselCode } from './steuerschluessel';

export const BELEGEINGANG_STATUS = ['erkannt', 'nicht_erkannt', 'wird_gelesen', 'fehler'] as const;
export type BelegeingangStatus = (typeof BELEGEINGANG_STATUS)[number];
export type BelegQuelle = 'ablage' | 'ordner';
export type ErkanntDurch = 'text' | 'claude' | 'hand';
export type BelegStufe = 'sicher' | 'moeglich' | 'mehrdeutig' | 'kein_treffer';

/** Eine Buchung, die zu einem Beleg passen könnte; Gründe als lesbare Texte („Betrag gleich“, „3 Tage später“). */
export interface BelegKandidat {
  buchungId: number;
  belegnummer: string;
  datum: string;
  text: string;
  betragCent: number;
  jahr: number;
  jahrGesperrt: boolean;
  hatBeleg: boolean;
  gruende: string[];
}

export interface BelegEingang {
  id: number;
  sha256: string;
  dateiname: string;
  mime: BelegMime;
  groesseBytes: number;
  quelle: BelegQuelle;
  status: BelegeingangStatus;
  hinweis: string | null;
  datum: string | null;
  betragCent: number | null;
  steuerCent: number | null;
  aussteller: string | null;
  rechnungsnummer: string | null;
  erkanntDurch: ErkanntDurch | null;
  /** Summe der Claude-Läufe für diese Datei (Schätzung des SDK). */
  kostenUsd: number;
  erstelltAm: string;
  /** null, solange Datum oder Betrag fehlen. */
  stufe: BelegStufe | null;
  /** Bester Kandidat zuerst, höchstens 5. */
  kandidaten: BelegKandidat[];
  /** Id eines älteren Belegs im Eingang mit gleichem Inhalt. */
  moeglichDoppeltMit: number | null;
}

export const BELEGEINGANG_MODI = ['manuell', 'automatisch'] as const;
export type BelegeingangModus = (typeof BELEGEINGANG_MODI)[number];

export const BelegeingangEinstellungenSchema = z.object({
  modus: z.enum(BELEGEINGANG_MODI),
  deckelUsd: z.number().min(0).max(1000),
  modell: z.enum(MODELLE),
});
export type BelegeingangEinstellungen = z.infer<typeof BelegeingangEinstellungenSchema>;
export const STANDARD_BELEGEINGANG: BelegeingangEinstellungen = { modus: 'manuell', deckelUsd: 2, modell: 'claude-sonnet-5-5' satisfies Modell };

export interface BelegeingangListe extends BelegeingangEinstellungen {
  eintraege: BelegEingang[];
  kostenMonatUsd: number;
  /** Letzter Lauf scheiterte an der Anmeldung oder der Assistent meldet keine Anmeldung. */
  anmeldungFehlt: boolean;
}

/** Felder, die der Benutzer in der Zeile ändert; null leert ein Feld, fehlende Felder bleiben. */
export const BelegFelderSchema = z.object({
  datum: IsoDatumSchema.nullable().optional(),
  betragCent: CentSchema.positive().nullable().optional(),
  aussteller: z.string().trim().max(200).nullable().optional(),
  rechnungsnummer: z.string().trim().max(100).nullable().optional(),
});
export type BelegFelder = z.infer<typeof BelegFelderSchema>;

export const BelegZuordnenSchema = z.object({ buchungId: z.number().int() });

export type AufnahmeErgebnis =
  | { art: 'aufgenommen'; eintrag: BelegEingang }
  | { art: 'duplikat'; ort: 'eingang'; eingangId: number }
  | { art: 'duplikat'; ort: 'buchung'; buchungId: number; belegnummer: string };

export interface ZuordnenErgebnis { belege: BelegInfo[]; hingSchon: boolean }

/** Vorbefüllung der Buchungs-Schublade aus einem Beleg. */
export interface BuchungsvorschlagBeleg {
  datum: string | null;
  text: string;
  bruttoCent: number | null;
  richtung: 'ausgabe';
  finanzkonto: string;
  gegenkonto: string | null;
  steuerschluessel: SteuerschluesselCode;
  /** Herkunft des Kontierungsvorschlags, etwa „Vorlage Software“ oder „wie Beleg 2025-03-004“. */
  quelle: string | null;
}
