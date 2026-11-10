import { z } from 'zod';
import { istGueltigesIsoDatum } from './datum';
import { STEUERSCHLUESSEL_CODES } from './steuerschluessel';
import { BUNDESLAENDER, BUNDESLAND_NAMEN, pruefeSteuernummer, steuernummerForm } from './steuernummer';

export const KontoNummerSchema = z.string().regex(/^\d{4}$/, 'Kontonummer muss vierstellig sein');
export const IsoDatumSchema = z
  .string()
  .min(1, 'Datum fehlt')
  .regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Datum im Format JJJJ-MM-TT')
  .refine((s) => s === '' || istGueltigesIsoDatum(s), 'Ungültiges Datum');
export const CentSchema = z.number().int('Beträge in ganzen Cent').safe();
export const SteuerschluesselCodeSchema = z.enum(STEUERSCHLUESSEL_CODES);
export const SeiteSchema = z.enum(['soll', 'haben']);
export const KontoTypSchema = z.enum(['aktiv', 'passiv', 'aufwand', 'ertrag', 'steuer', 'eigenkapital_ergebnis']);
export const HerkunftSchema = z.enum(['manuell', 'vorlage', 'bankimport', 'abschluss', 'migration']);
export type Herkunft = z.infer<typeof HerkunftSchema>;

export const ZeileEingabeSchema = z.object({
  konto: KontoNummerSchema,
  seite: SeiteSchema,
  betragCent: CentSchema.positive(),
  steuerschluessel: SteuerschluesselCodeSchema.nullable().default(null),
  erzeugtDurchSteuer: z.boolean().default(false),
});
export type ZeileEingabe = z.infer<typeof ZeileEingabeSchema>;

const BuchungKopfSchema = z.object({
  datum: IsoDatumSchema,
  belegnummer: z.string().trim().min(1).max(30).optional(),
  text: z.string().trim().min(1).max(200),
  notiz: z.string().max(1000).optional(),
  /** Projekt der Buchung; weggelassen = Vorgabe (Vorlage) bzw. beim Ändern unverändert, null = allgemein. */
  projektId: z.number().int().nullable().optional(),
});

export const EinfacheBuchungEingabeSchema = BuchungKopfSchema.extend({
  art: z.literal('einfach'),
  richtung: z.enum(['ausgabe', 'einnahme']),
  bruttoCent: CentSchema.positive(),
  finanzkonto: KontoNummerSchema,
  gegenkonto: KontoNummerSchema,
  steuerschluessel: SteuerschluesselCodeSchema,
  /** Abgespaltenes Bankentgelt (z. B. Auslandseinsatzentgelt), wird auf 4970 gebucht; nur bei Ausgaben. */
  entgeltCent: CentSchema.nonnegative().optional(),
  /** Gesetzt, wenn die Maske aus einer Vorlage gefüllt wurde; die Buchung erhält herkunft = vorlage. */
  vorlageId: z.number().int().nullable().default(null),
});
export type EinfacheBuchungEingabe = z.infer<typeof EinfacheBuchungEingabeSchema>;

export const ManuelleBuchungEingabeSchema = BuchungKopfSchema.extend({
  art: z.literal('manuell'),
  zeilen: z.array(ZeileEingabeSchema).min(2, 'Mindestens zwei Zeilen'),
});
export type ManuelleBuchungEingabe = z.infer<typeof ManuelleBuchungEingabeSchema>;

export const BuchungEingabeSchema = z.discriminatedUnion('art', [EinfacheBuchungEingabeSchema, ManuelleBuchungEingabeSchema]);
export type BuchungEingabe = z.infer<typeof BuchungEingabeSchema>;

export const ZeileSchema = z.object({
  id: z.number().int(),
  konto: KontoNummerSchema,
  kontoName: z.string(),
  seite: SeiteSchema,
  betragCent: CentSchema,
  steuerschluessel: SteuerschluesselCodeSchema.nullable(),
  erzeugtDurchSteuer: z.boolean(),
});
export type Zeile = z.infer<typeof ZeileSchema>;

export const BelegMimeSchema = z.enum(['application/pdf', 'image/png', 'image/jpeg', 'application/xml']);
export type BelegMime = z.infer<typeof BelegMimeSchema>;
export const BelegInfoSchema = z.object({
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  dateiname: z.string(),
  mime: BelegMimeSchema,
  groesseBytes: z.number().int().positive(),
});
export type BelegInfo = z.infer<typeof BelegInfoSchema>;

export const BuchungSchema = z.object({
  id: z.number().int(),
  jahr: z.number().int(),
  datum: IsoDatumSchema,
  belegnummer: z.string(),
  text: z.string(),
  herkunft: HerkunftSchema,
  abschlussSchritt: z.string().nullable(),
  stornoFuerId: z.number().int().nullable(),
  notiz: z.string().nullable(),
  zeilen: z.array(ZeileSchema),
  belege: z.array(BelegInfoSchema).optional(),
  projektId: z.number().int().nullable().optional(),
});
export type Buchung = z.infer<typeof BuchungSchema>;

export const GeschaeftsjahrStatusSchema = z.enum(['offen', 'abgeschlossen', 'geaendert_nach_abschluss']);
export type GeschaeftsjahrStatus = z.infer<typeof GeschaeftsjahrStatusSchema>;

export const GeschaeftsjahrSchema = z.object({
  id: z.number().int(),
  jahr: z.number().int(),
  status: GeschaeftsjahrStatusSchema,
  abgeschlossenAm: z.string().nullable(),
  ebilanzExportiertAm: z.string().nullable(),
  taxonomieVersion: z.string(),
});
export type Geschaeftsjahr = z.infer<typeof GeschaeftsjahrSchema>;

export const JahrEingabeSchema = z.object({ jahr: z.number().int().min(2000).max(2100) });

export const EntsperrenEingabeSchema = z.object({
  begruendung: z.string().trim().min(5, 'Begründung mit mindestens 5 Zeichen').max(500),
  bestaetigung: z.number().int(),
});
export type EntsperrenEingabe = z.infer<typeof EntsperrenEingabeSchema>;

export const KontoSchema = z.object({
  id: z.number().int(),
  nummer: KontoNummerSchema,
  name: z.string(),
  typ: KontoTypSchema,
  taxonomiePosition: z.string().nullable(),
  aktiv: z.boolean(),
});
export type Konto = z.infer<typeof KontoSchema>;

export const KontoEingabeSchema = z.object({
  nummer: KontoNummerSchema,
  // DATEV-Bezeichnungen im SKR03 sind bis zu 182 Zeichen lang.
  name: z.string().trim().min(1).max(200),
  typ: KontoTypSchema,
  taxonomiePosition: z.string().nullable().default(null),
  aktiv: z.boolean().default(true),
});
export type KontoEingabe = z.infer<typeof KontoEingabeSchema>;

export const ProtokollAktionSchema = z.enum(['erstellt', 'geaendert', 'geloescht', 'jahr_entsperrt', 'jahr_abgeschlossen', 'migriert']);
export type ProtokollAktion = z.infer<typeof ProtokollAktionSchema>;

export interface JahrGesperrtDetails {
  jahr: number;
  abgeschlossenAm: string | null;
  ebilanzExportiertAm: string | null;
  folgejahre: number[];
}

// ---- Plan B ----

export const AfaMethodeSchema = z.enum(['linear', 'gwg_sofort']);
export type AfaMethode = z.infer<typeof AfaMethodeSchema>;

const AnlageFelderSchema = z.object({
  bezeichnung: z.string().trim().min(1).max(200),
  konto: KontoNummerSchema,
  afaKonto: KontoNummerSchema,
  anschaffungDatum: IsoDatumSchema,
  anschaffungCent: CentSchema.nonnegative(),
  nutzungsdauerMonate: z.number().int().positive().max(1200),
  methode: AfaMethodeSchema,
  restwertCent: CentSchema.nonnegative().default(0),
  abgangDatum: IsoDatumSchema.nullable().default(null),
  anschaffungsBuchungId: z.number().int().nullable().default(null),
  buchwertStartCent: CentSchema.nonnegative().nullable().default(null),
  buchwertStartJahr: z.number().int().min(2000).max(2100).nullable().default(null),
});
export const AnlageEingabeSchema = AnlageFelderSchema.refine((a) => (a.buchwertStartCent === null) === (a.buchwertStartJahr === null), {
  message: 'Startbuchwert und Startjahr nur zusammen angeben',
  path: ['buchwertStartJahr'],
});
export type AnlageEingabe = z.infer<typeof AnlageEingabeSchema>;
export const AnlageSchema = AnlageFelderSchema.extend({ id: z.number().int(), kontoName: z.string(), afaKontoName: z.string(), projektId: z.number().int().nullable() });
export type Anlage = z.infer<typeof AnlageSchema>;

const VorlageFelderSchema = z.object({
  name: z.string().trim().min(1).max(100),
  textMuster: z.string().trim().max(200).default(''),
  gegenkonto: KontoNummerSchema,
  finanzkonto: KontoNummerSchema.default('1200'),
  richtung: z.enum(['ausgabe', 'einnahme']),
  steuerschluessel: SteuerschluesselCodeSchema.default('KEIN'),
  importRegex: z.string().trim().max(200).nullable().default(null),
  projektId: z.number().int().nullable().default(null),
});
export const VorlageEingabeSchema = VorlageFelderSchema.refine(
  (v) => {
    if (v.importRegex === null || v.importRegex === '') return true;
    try {
      new RegExp(v.importRegex, 'i');
      return true;
    } catch {
      return false;
    }
  },
  { message: 'Ungültiger regulärer Ausdruck', path: ['importRegex'] },
);
export type VorlageEingabe = z.infer<typeof VorlageEingabeSchema>;
export const VorlageSchema = VorlageFelderSchema.extend({ id: z.number().int(), gegenkontoName: z.string(), finanzkontoName: z.string() });
export type Vorlage = z.infer<typeof VorlageSchema>;

export const BankimportProfilEingabeSchema = z.object({
  name: z.string().trim().min(1).max(100),
  finanzkonto: KontoNummerSchema.default('1200'),
  trennzeichen: z.enum([';', ',', '\t']),
  kodierung: z.enum(['utf-8', 'windows-1252']),
  kopfzeilenUeberspringen: z.number().int().min(0).max(50).default(0),
  spalteDatum: z.string().trim().min(1).max(100),
  spalteBetrag: z.string().trim().min(1).max(100),
  spalteText: z.string().trim().min(1).max(100),
  spalteEmpfaenger: z.string().trim().min(1).max(100).nullable().default(null),
  spalteSender: z.string().trim().min(1).max(100).nullable().default(null),
  spalteZweck: z.string().trim().min(1).max(100).nullable().default(null),
  spalteSaldo: z.string().trim().min(1).max(100).nullable().default(null),
  datumsformat: z.enum(['TT.MM.JJJJ', 'JJJJ-MM-TT']),
  dezimaltrenner: z.enum([',', '.']),
});
export type BankimportProfilEingabe = z.infer<typeof BankimportProfilEingabeSchema>;
export const BankimportProfilSchema = BankimportProfilEingabeSchema.extend({ id: z.number().int() });
export type BankimportProfil = z.infer<typeof BankimportProfilSchema>;

export const KontoauszugSaldoEingabeSchema = z.object({
  konto: KontoNummerSchema,
  datum: IsoDatumSchema,
  saldoCent: CentSchema,
});
export type KontoauszugSaldoEingabe = z.infer<typeof KontoauszugSaldoEingabeSchema>;

export const EinstellungenSchema = z.object({
  hebesatzProzent: z.number().min(0).max(2000).default(0),
  verlustvortragKstCent: CentSchema.nonnegative().default(0),
  verlustvortragGewstCent: CentSchema.nonnegative().default(0),
  verlustvortragStandJahr: z.number().int().min(2000).max(2100).nullable().default(null),
});
export type Einstellungen = z.infer<typeof EinstellungenSchema>;

export const AbschlussSchrittSchema = z.enum(['afa', 'ust', 'rueckstellung', 'ergebnis', 'verwendung']);
export type AbschlussSchritt = z.infer<typeof AbschlussSchrittSchema>;

export const RueckstellungEingabeSchema = z.object({
  kstCent: CentSchema.nonnegative(),
  solzCent: CentSchema.nonnegative(),
  gewstCent: CentSchema.nonnegative(),
});
export type RueckstellungEingabe = z.infer<typeof RueckstellungEingabeSchema>;

export const BankimportZeileEingabeSchema = z.object({
  datum: IsoDatumSchema,
  betragCent: CentSchema.refine((c) => c !== 0, 'Betrag darf nicht null sein'),
  text: z.string().trim().min(1).max(200),
  gegenkonto: KontoNummerSchema.nullable().default(null),
  steuerschluessel: SteuerschluesselCodeSchema.default('KEIN'),
  vorlageId: z.number().int().nullable().default(null),
  /** Abgespaltenes Auslandseinsatzentgelt, gebucht auf 4970. */
  entgeltCent: CentSchema.nonnegative().optional(),
  /** Originaltext der Bankzeile; wird Notiz der Buchung. */
  notiz: z.string().max(1000).optional(),
  aktion: z.enum(['buchen', 'klaerung', 'ueberspringen']),
  /** Zahlung auf Rechnungen: Kunde und Teilbeträge; ersetzt Gegenkonto und Steuerschlüssel. */
  kundeId: z.number().int().optional(),
  rechnungen: z.array(z.object({ rechnungId: z.number().int(), betragCent: CentSchema })).min(1).optional(),
  /** Projekt der Buchung; weggelassen = Projekt der Vorlage. */
  projektId: z.number().int().nullable().optional(),
});
export type BankimportZeileEingabe = z.infer<typeof BankimportZeileEingabeSchema>;
export const BankimportUebernehmenSchema = z.object({
  profilId: z.number().int(),
  zeilen: z.array(BankimportZeileEingabeSchema),
  saldo: z.object({ datum: IsoDatumSchema, saldoCent: CentSchema }).nullable().default(null),
});
export type BankimportUebernehmen = z.infer<typeof BankimportUebernehmenSchema>;

// ---- Plan C ----

const Text = (max: number) => z.string().trim().max(max);

export const StammdatenSchema = z
  .object({
    firma: Text(200).min(1, 'Firma fehlt'),
    rechtsform: z.literal('GmbH').default('GmbH'),
    strasse: Text(200).default(''),
    hausnummer: Text(20).default(''),
    plz: Text(5).regex(/^(\d{5})?$/, 'Postleitzahl hat fünf Ziffern').default(''),
    ort: Text(100).default(''),
    registergericht: Text(100).default(''),
    handelsregisternummer: Text(50).default(''),
    bundesland: z.enum(BUNDESLAENDER).default('BY'),
    steuernummer: Text(20).default(''),
    finanzamt: Text(100).default(''),
    ustId: Text(11).regex(/^(DE\d{9})?$/, 'USt-IdNr. in der Form DE123456789').default(''),
    wirtschaftsId: Text(20).regex(/^(DE\d{9}-\d{5})?$/, 'W-IdNr. in der Form DE123456789-00001').default(''),
    geschaeftsfuehrer: Text(200).default(''),
    gesellschafter: Text(500).default(''),
    steuerlicheBeratung: z.boolean().default(false),
    angabenUnterBilanz: Text(2000).default(''),
    versteuerung: z.enum(['ist', 'soll']).default('ist'),
  })
  .superRefine((s, ctx) => {
    if (s.steuernummer !== '' && !pruefeSteuernummer(s.steuernummer, s.bundesland)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['steuernummer'], message: `Steuernummer in der Form ${steuernummerForm(s.bundesland)} (${BUNDESLAND_NAMEN[s.bundesland]})` });
    }
  });
export type Stammdaten = z.infer<typeof StammdatenSchema>;

export const FristStatusEingabeSchema = z.object({
  erledigtAm: IsoDatumSchema.nullable(),
  notiz: z.string().trim().max(500).default(''),
});
export type FristStatusEingabe = z.infer<typeof FristStatusEingabeSchema>;
