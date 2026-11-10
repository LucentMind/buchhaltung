import { z } from 'zod';
import type { Cent } from '../geld';
import { CentSchema, IsoDatumSchema, KontoNummerSchema } from '../schemas';
import { EINHEIT_CODES } from './einheiten';
import { ibanFehler, normalisiereIban } from './iban';
import { pruefeNummernformat } from './nummern';
import { STEUERFREI_GESPERRT } from './pflichtangaben';
import type { AnteilJeSatz, PositionBerechnet, Preisart, RechnungSatz, SteuerZeile } from './rechnen';

const T = (max: number) => z.string().trim().max(max);
const Email = T(200).refine((s) => s === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s), 'E-Mail-Adresse ungültig');
const SatzSchema = z.union([z.literal(19), z.literal(7), z.literal(0)]);

export const KundeTypSchema = z.enum(['unternehmen', 'privat']);
export type KundeTyp = z.infer<typeof KundeTypSchema>;
export const RechnungFormatSchema = z.enum(['zugferd', 'xrechnung', 'pdf']);
export type RechnungFormat = z.infer<typeof RechnungFormatSchema>;
export const PreisartSchema = z.enum(['netto', 'brutto']);
export type RechnungArt = 'rechnung' | 'korrektur' | 'storno' | 'altposten';
export type RechnungStatus = 'entwurf' | 'festgeschrieben' | 'storniert';
export type Versteuerung = 'ist' | 'soll';
export type ZuordnungArt = 'zahlung' | 'zahlung_storno' | 'ausbuchung' | 'guthaben' | 'verrechnung';
export type Zahlstatus = 'entwurf' | 'offen' | 'teilbezahlt' | 'bezahlt' | 'ausgebucht' | 'storniert';

export const KundeEingabeSchema = z
  .object({
    nummer: T(20).optional(),
    typ: KundeTypSchema,
    name: T(200).min(1, 'Name fehlt'),
    zusatz: T(200).default(''),
    ansprechpartner: T(200).default(''),
    strasse: T(200).default(''),
    hausnummer: T(20).default(''),
    plz: T(5).regex(/^(\d{5})?$/, 'Postleitzahl hat fünf Ziffern').default(''),
    ort: T(100).default(''),
    email: Email.default(''),
    ustId: T(11).regex(/^(DE\d{9})?$/, 'USt-IdNr. in der Form DE123456789').default(''),
    kaeuferreferenz: T(100).default(''),
    format: RechnungFormatSchema.default('zugferd'),
    zahlungszielTage: z.number().int().min(0).max(365).nullable().default(null),
    notiz: T(1000).default(''),
    aktiv: z.boolean().default(true),
    standardProjektId: z.number().int().nullable().default(null),
  })
  .transform((k) => (k.typ === 'privat' ? { ...k, format: 'pdf' as const } : k))
  .superRefine((k, ctx) => {
    if (k.format === 'xrechnung' && k.kaeuferreferenz === '') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['kaeuferreferenz'], message: 'XRechnung braucht eine Käuferreferenz (Leitweg-ID)' });
  });
export type KundeEingabe = z.input<typeof KundeEingabeSchema>;
export type Kunde = z.output<typeof KundeEingabeSchema> & { id: number; nummer: string };

export const ArtikelEingabeSchema = z
  .object({
    nummer: T(20).optional(),
    name: T(200).min(1, 'Name fehlt'),
    beschreibung: T(1000).default(''),
    einheit: z.enum(EINHEIT_CODES).default('C62'),
    preisCent: CentSchema,
    preisBrutto: z.boolean().default(false),
    steuersatz: SatzSchema,
    befreiungsgrund: T(200).default(''),
    erloeskonto: KontoNummerSchema,
    aktiv: z.boolean().default(true),
  })
  .refine((a) => a.steuersatz !== 0, { path: ['steuersatz'], message: STEUERFREI_GESPERRT });
export type ArtikelEingabe = z.input<typeof ArtikelEingabeSchema>;
export type Artikel = z.output<typeof ArtikelEingabeSchema> & { id: number; nummer: string };

export const PositionEingabeSchema = z.object({
  artikelId: z.number().int().nullable().default(null),
  text: T(500).min(1, 'Text der Position fehlt'),
  mengeMilli: z.number().int().positive('Menge muss größer als null sein').max(1_000_000_000),
  einheit: z.enum(EINHEIT_CODES).default('C62'),
  preisCent: CentSchema,
  steuersatz: SatzSchema,
  befreiungsgrund: T(200).default(''),
  erloeskonto: KontoNummerSchema,
});

export const RechnungEntwurfSchema = z
  .object({
    kundeId: z.number().int(),
    betreff: T(200).default(''),
    rechnungsdatum: IsoDatumSchema,
    leistungVon: IsoDatumSchema,
    leistungBis: IsoDatumSchema.nullable().default(null),
    preisart: PreisartSchema,
    /** null = Format des Kunden. */
    format: RechnungFormatSchema.nullable().default(null),
    kaeuferreferenz: T(100).nullable().default(null),
    kopftext: T(2000).default(''),
    /** null = Standardtext aus den Einstellungen. */
    fusstext: T(2000).nullable().default(null),
    zahlungstext: T(2000).nullable().default(null),
    positionen: z.array(PositionEingabeSchema).max(200),
    /** Weggelassen: Standardprojekt des Kunden; null: allgemein. */
    projektId: z.number().int().nullable().optional(),
  })
  .refine((e) => e.leistungBis === null || e.leistungBis >= e.leistungVon, { path: ['leistungBis'], message: 'Leistungszeitraum endet vor dem Beginn' });
export type RechnungEntwurf = z.output<typeof RechnungEntwurfSchema>;

export const RechnungEinstellungSchema = z.object({
  iban: z.string().transform(normalisiereIban).superRefine((s, ctx) => { const f = ibanFehler(s); if (f) ctx.addIssue({ code: z.ZodIssueCode.custom, message: f }); }).default(''),
  bic: T(11).transform((s) => s.toUpperCase()).refine((s) => /^([A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?)?$/.test(s), 'BIC hat 8 oder 11 Stellen, z. B. COBADEFFXXX').default(''),
  bank: T(100).default(''),
  kontaktName: T(200).default(''),
  email: Email.default(''),
  telefon: T(50).default(''),
  website: T(200).default(''),
  zahlungszielTage: z.number().int().min(0).max(365).default(14),
  bagatellCent: CentSchema.nonnegative().default(500),
  mahnfristTage: z.number().int().min(1).max(90).default(10),
  formatRechnung: T(30).superRefine((s, ctx) => { const f = pruefeNummernformat(s); if (f) ctx.addIssue({ code: z.ZodIssueCode.custom, message: f }); }),
  formatKunde: T(30).superRefine((s, ctx) => { const f = pruefeNummernformat(s); if (f) ctx.addIssue({ code: z.ZodIssueCode.custom, message: f }); }),
  textZahlung: T(2000).default(''),
  textFussUnternehmen: T(2000).default(''),
  textFussPrivat: T(2000).default(''),
  textMahnung1: T(2000).default(''),
  textMahnung2: T(2000).default(''),
  textMahnung3: T(2000).default(''),
});
export type RechnungEinstellung = z.output<typeof RechnungEinstellungSchema> & { logo: boolean; letzteRechnung: number; letzteKunde: number };

export const LetzteNummerSchema = z.object({ kreis: z.enum(['rechnung', 'kunde']), letzte: z.number().int().min(0) });

export const AltpostenEingabeSchema = z.object({
  kundeId: z.number().int(),
  nummer: T(30).min(1, 'Nummer fehlt'),
  rechnungsdatum: IsoDatumSchema,
  leistungVon: IsoDatumSchema,
  leistungBis: IsoDatumSchema.nullable().default(null),
  faelligAm: IsoDatumSchema,
  betreff: T(200).default(''),
  /** true: App bucht die Forderung; false: Forderung steht schon im Saldovortrag. */
  buchen: z.boolean(),
  saetze: z.array(z.object({ satz: SatzSchema.refine((s) => s !== 0, STEUERFREI_GESPERRT), nettoCent: CentSchema.positive(), steuerCent: CentSchema.nonnegative(), erloeskonto: KontoNummerSchema, befreiungsgrund: T(200).default('') })).min(1).max(3)
    .refine((x) => new Set(x.map((s) => s.satz)).size === x.length, 'Jeder Steuersatz darf nur einmal vorkommen'),
}).refine((e) => e.leistungBis === null || e.leistungBis >= e.leistungVon, { path: ['leistungBis'], message: 'Leistungszeitraum endet vor dem Beginn' });
export type AltpostenEingabe = z.output<typeof AltpostenEingabeSchema>;

export const ZahlungEingabeSchema = z.discriminatedUnion('art', [
  z.object({ art: z.literal('erfassen'), finanzkonto: z.enum(['1200', '1000', '1360']), datum: IsoDatumSchema, betragCent: CentSchema.positive() }),
  z.object({ art: z.literal('zuordnen'), buchungId: z.number().int(), betragCent: CentSchema.positive() }),
]);
export type ZahlungEingabe = z.output<typeof ZahlungEingabeSchema>;

export const AusbuchenEingabeSchema = z.object({ art: z.enum(['rest', 'verlust']), datum: IsoDatumSchema, begruendung: T(500).default('') })
  .refine((a) => a.art !== 'verlust' || a.begruendung.length > 0, { path: ['begruendung'], message: 'Begründung ist Pflicht' });
export type AusbuchenEingabe = z.output<typeof AusbuchenEingabeSchema>;

export const VerrechnenEingabeSchema = z.object({ rechnungId: z.number().int(), betragCent: CentSchema.positive(), datum: IsoDatumSchema });
export type VerrechnenEingabe = z.output<typeof VerrechnenEingabeSchema>;

export const MahnungEingabeSchema = z.object({ datum: IsoDatumSchema, frist: IsoDatumSchema, text: T(2000).min(1), frueher: z.boolean().default(false) });
export type MahnungEingabe = z.output<typeof MahnungEingabeSchema>;

export interface Befund {
  feld: string;
  text: string;
  ziel: 'stammdaten' | 'rechnungseinstellungen' | 'kunde' | 'rechnung';
}

/** Eingefrorener Inhalt einer festgeschriebenen Rechnung; Eingabe für PDF und XML. */
export interface Rechnungsdaten {
  art: Exclude<RechnungArt, 'altposten'>;
  nummer: string;
  bezugNummer: string | null;
  bezugDatum: string | null;
  rechnungsdatum: string;
  leistungVon: string;
  leistungBis: string | null;
  faelligAm: string;
  betreff: string;
  kopftext: string;
  fusstext: string;
  zahlungstext: string;
  preisart: Preisart;
  format: RechnungFormat;
  kaeuferreferenz: string | null;
  versteuerung: Versteuerung;
  absender: {
    firma: string; strasse: string; hausnummer: string; plz: string; ort: string;
    steuernummer: string; ustId: string; registergericht: string; handelsregisternummer: string; geschaeftsfuehrer: string;
    iban: string; bic: string; bank: string; kontaktName: string; email: string; telefon: string; website: string;
  };
  kunde: { nummer: string; typ: KundeTyp; name: string; zusatz: string; ansprechpartner: string; strasse: string; hausnummer: string; plz: string; ort: string; email: string; ustId: string };
  positionen: PositionBerechnet[];
  steuer: SteuerZeile[];
  nettoCent: Cent;
  steuerCent: Cent;
  bruttoCent: Cent;
}

export interface Zuordnung {
  id: number;
  art: ZuordnungArt;
  datum: string;
  betragCent: Cent;
  buchungId: number | null;
  belegnummer: string | null;
  anteile: AnteilJeSatz[];
}

export interface MahnungInfo { id: number; stufe: number; datum: string; frist: string; offenCent: Cent; text: string }

export interface RechnungKopf {
  id: number;
  art: RechnungArt;
  bezugId: number | null;
  nummer: string | null;
  status: RechnungStatus;
  zahlstatus: Zahlstatus;
  kundeId: number;
  kundeName: string;
  projektId?: number | null;
  /** Projekt der erzeugten Buchung; weicht es vom Projekt der Rechnung ab, zeigt die Rechnungsansicht das an. */
  buchungProjektId?: number | null;
  betreff: string;
  rechnungsdatum: string;
  leistungVon: string;
  leistungBis: string | null;
  faelligAm: string | null;
  preisart: Preisart;
  format: RechnungFormat;
  nettoCent: Cent;
  steuerCent: Cent;
  bruttoCent: Cent;
  /** Positiv: Kunde schuldet; negativ: Kunde hat zu bekommen (Korrektur nach Zahlung). */
  offenCent: Cent;
  ueberfaelligTage: number;
  mahnstufe: number;
  versteuerung: Versteuerung | null;
  buchungId: number | null;
  altpostenGebucht: boolean | null;
}

export interface RechnungBerechnung {
  positionen: PositionBerechnet[];
  steuer: SteuerZeile[];
  nettoCent: Cent;
  steuerCent: Cent;
  bruttoCent: Cent;
  rundungsdifferenzCent: Cent;
  befunde: Befund[];
  /** Nummer, die beim Festschreiben vergeben würde. */
  naechsteNummer: string;
}

export interface RechnungDetail extends RechnungKopf {
  kaeuferreferenz: string | null;
  kopftext: string;
  fusstext: string | null;
  zahlungstext: string | null;
  positionen: PositionBerechnet[];
  steuer: SteuerZeile[];
  zuordnungen: Zuordnung[];
  mahnungen: MahnungInfo[];
  dateiSha256: string | null;
  sichtkopieSha256: string | null;
}

export interface OffenerPosten {
  rechnungId: number | null;
  kundeId: number;
  kundeName: string;
  nummer: string | null;
  rechnungsdatum: string | null;
  faelligAm: string | null;
  bruttoCent: Cent;
  offenCent: Cent;
  ueberfaelligTage: number;
  mahnstufe: number;
  art: RechnungArt | 'guthaben';
}

export type { RechnungSatz };
