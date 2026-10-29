import { z } from 'zod';

/** Anlass einer Sicherung; steht im Manifest und im Status. */
export const SICHERUNG_ANLAESSE = ['manuell', 'herunterfahren', 'jahresabschluss', 'excel_import', 'bankimport', 'vor_wiederherstellung', 'vor_import_ersetzen', 'rechnung'] as const;
export type SicherungAnlass = (typeof SICHERUNG_ANLAESSE)[number];

/** Befunde der Integritätsprüfung; `BELEGDATEI_*` statt `BELEG_*`, damit sie nicht mit der Plausibilitätsprüfung „Buchung ohne Beleg“ verwechselt werden. */
export const BEFUND_CODES = ['DB_INTEGRITAET', 'FREMDSCHLUESSEL', 'BELEGDATEI_FEHLT', 'BELEGDATEI_HASH', 'BELEGDATEI_VERWAIST', 'TEMP_RESTE'] as const;

export const SicherungBefundSchema = z.object({
  code: z.enum(BEFUND_CODES),
  schwere: z.enum(['fehler', 'hinweis']),
  text: z.string(),
  sha256: z.string().optional(),
  buchungIds: z.array(z.number().int()).optional(),
});
export type SicherungBefund = z.infer<typeof SicherungBefundSchema>;

const JahrKennzahlSchema = z.object({ jahr: z.number().int(), status: z.string(), buchungen: z.number().int().nonnegative() });
export type JahrKennzahl = z.infer<typeof JahrKennzahlSchema>;

export const ManifestSchema = z.object({
  format: z.literal(1),
  erstellt: z.string().datetime({ offset: true }),
  anlass: z.enum(SICHERUNG_ANLAESSE),
  appVersion: z.string(),
  schemaVersion: z.number().int().nonnegative(),
  datenbankDatei: z.string().regex(/^[A-Za-z0-9_.-]+\.sqlite$/),
  seitengroesse: z.number().int().positive(),
  firma: z.string(),
  jahre: z.array(JahrKennzahlSchema),
  belege: z.number().int().nonnegative(),
  letzteAenderung: z.string().nullable(),
  dateien: z.array(z.object({ pfad: z.string().min(1), bytes: z.number().int().nonnegative(), sha256: z.string().regex(/^[0-9a-f]{64}$/) })),
  pruefung: z.object({ ok: z.boolean(), befunde: z.array(SicherungBefundSchema) }),
});
export type Manifest = z.infer<typeof ManifestSchema>;

/** Kennzahlen eines Datenbestands für Manifest und Vorschau. */
export interface StandKennzahlen { firma: string; jahre: JahrKennzahl[]; belege: number; letzteAenderung: string | null }

export interface SicherungLauf { zeitpunkt: string; datei: string; anlass: SicherungAnlass; befunde: SicherungBefund[] }
export interface SicherungFehler { zeitpunkt: string; anlass: SicherungAnlass; nachricht: string }
export interface WiederherstellungEintrag { zeitpunkt: string; quelle: string; quelleErstellt: string; sicherheitssicherung: string }
export interface PruefErgebnis { zeitpunkt: string; art: 'start' | 'voll'; befunde: SicherungBefund[] }

export interface SicherungStatus {
  zielordner: string | null;
  zielErreichbar: boolean;
  letzteSicherung: SicherungLauf | null;
  letzterFehler: SicherungFehler | null;
  letzteAenderung: string | null;
  laeuft: boolean;
  wartung: boolean;
  pruefung: PruefErgebnis | null;
  wiederherstellungen: WiederherstellungEintrag[];
}

export interface ArchivInfo {
  name: string;
  bytes: number;
  lesbar: boolean;
  erstellt: string | null;
  anlass: SicherungAnlass | null;
  jahre: JahrKennzahl[];
  belege: number | null;
  pruefungOk: boolean | null;
}

export interface ArchivPruefung { name: string; befunde: SicherungBefund[]; sperrgrund: string | null }

export interface WiederherstellungVorschau {
  id: string;
  quelle: string;
  erstellt: string;
  /** Erstelldatum JJJJ-MM-TT in Europe/Berlin; die Bestätigung verlangt es als TT.MM.JJJJ. */
  erstelltDatum: string;
  anlass: SicherungAnlass;
  archiv: StandKennzahlen;
  aktuell: StandKennzahlen;
  befunde: SicherungBefund[];
  warnungen: string[];
  sperrgrund: string | null;
}

export const SicherungEinstellungenSchema = z.object({ zielordner: z.string().max(1000) });
export const WiederherstellungQuelleSchema = z.object({ archiv: z.string().min(1).max(200) });
export const WiederherstellungAusfuehrenSchema = z.object({ bestaetigung: z.string().max(20) });

/** Bestätigungstext beim Wiederherstellen: ISO-Datum JJJJ-MM-TT als TT.MM.JJJJ. */
export const bestaetigungFuer = (isoDatum: string): string => `${isoDatum.slice(8, 10)}.${isoDatum.slice(5, 7)}.${isoDatum.slice(0, 4)}`;
