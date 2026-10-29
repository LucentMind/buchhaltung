import { ABSCHLUSS_SCHRITTE, FRIST_ARTEN, STEUERSCHLUESSEL_CODES, istGueltigesIsoDatum, BUNDESLAENDER, type SteuerschluesselCode } from '@buchhaltung/shared';
import { z } from 'zod';

// Zod-4-Spiegel der Zod-3-Eingabeschemas aus `@buchhaltung/shared`. Die maßgebliche Validierung
// (inkl. Trimmen) macht der Port-Adapter mit den shared-Schemas; hier entsteht das JSON-Schema für das Modell.

export const KontoZ = z.string().regex(/^\d{4}$/).describe('Vierstellige SKR03-Kontonummer mit führender Null, z. B. "1200" (Bank) oder "0490".');
export const DatumZ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(istGueltigesIsoDatum, 'Ungültiges Datum').describe('Datum als JJJJ-MM-TT, z. B. "2026-03-12".');
export const CentZ = z.number().int().describe('Betrag in Cent als ganze Zahl: 59,99 € = 5999.');
export const SteuerschluesselZ = z.enum(STEUERSCHLUESSEL_CODES.filter((c) => c !== 'UST19_NF' && c !== 'UST7_NF') as [SteuerschluesselCode, ...SteuerschluesselCode[]]).describe('VST19, VST7 (Vorsteuer), UST19, UST7 (Umsatzsteuer), FREI, KEIN, RC19_EU, RC19_DRITT (Reverse Charge § 13b), IGE19 (innergemeinschaftlicher Erwerb).');
export const JahrZ = z.number().int().min(2000).max(2100).describe('Geschäftsjahr = Kalenderjahr, z. B. 2026.');
export const AbschlussSchrittZ = z.enum(ABSCHLUSS_SCHRITTE);
export const FristArtZ = z.enum(FRIST_ARTEN);

export const ZeileEingabeZ = z.object({
  konto: KontoZ,
  seite: z.enum(['soll', 'haben']),
  betragCent: CentZ.positive(),
  steuerschluessel: SteuerschluesselZ.nullable().default(null).describe('Nur auf der Netto-Zeile setzen.'),
  erzeugtDurchSteuer: z.boolean().default(false),
});

const Kopf = {
  datum: DatumZ,
  belegnummer: z.string().min(1).max(30).optional().describe('Leer lassen, dann wird JJJJ-MM-NNN vergeben.'),
  text: z.string().min(1).max(200).describe('Buchungstext, z. B. "Adobe Creative Cloud März 2026".'),
  notiz: z.string().max(1000).optional(),
};

export const EinfacheBuchungZ = z.object({
  ...Kopf,
  art: z.literal('einfach'),
  richtung: z.enum(['ausgabe', 'einnahme']),
  bruttoCent: CentZ.positive().describe('Bruttobetrag; Netto und Steuer werden aus dem Steuerschlüssel berechnet.'),
  finanzkonto: KontoZ.describe('Meist "1200" (Bank) oder "1000" (Kasse).'),
  gegenkonto: KontoZ.describe('Sach- oder Erlöskonto.'),
  steuerschluessel: SteuerschluesselZ,
  entgeltCent: CentZ.nonnegative().optional().describe('Abgespaltenes Bankentgelt (Auslandseinsatz), wird auf 4970 gebucht; nur bei Ausgaben.'),
  vorlageId: z.number().int().nullable().default(null),
});

export const ManuelleBuchungZ = z.object({
  ...Kopf,
  art: z.literal('manuell'),
  zeilen: z.array(ZeileEingabeZ).min(2).describe('Summe Soll muss Summe Haben entsprechen.'),
});

export const BuchungEingabeZ = {
  eingabe: z.discriminatedUnion('art', [EinfacheBuchungZ, ManuelleBuchungZ]).describe('Bevorzugt art "einfach"; "manuell" nur bei mehr als zwei Sachkonten.'),
};

export const KontoEingabeZ = {
  eingabe: z.object({
    nummer: KontoZ,
    name: z.string().min(1).max(200),
    typ: z.enum(['aktiv', 'passiv', 'aufwand', 'ertrag', 'steuer', 'eigenkapital_ergebnis']),
    taxonomiePosition: z.string().nullable().default(null),
    aktiv: z.boolean().default(true),
  }),
};

export const VorlageEingabeZ = {
  eingabe: z
    .object({
      name: z.string().min(1).max(100),
      textMuster: z.string().max(200).default(''),
      gegenkonto: KontoZ,
      finanzkonto: KontoZ.default('1200'),
      richtung: z.enum(['ausgabe', 'einnahme']),
      steuerschluessel: SteuerschluesselZ.default('KEIN'),
      importRegex: z.string().max(200).nullable().default(null),
    })
    .refine(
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
    ),
};

export const AnlageEingabeZ = {
  eingabe: z
    .object({
      bezeichnung: z.string().min(1).max(200),
      konto: KontoZ.describe('Anlagekonto, z. B. "0490".'),
      afaKonto: KontoZ.describe('AfA-Aufwandskonto, z. B. "4830".'),
      anschaffungDatum: DatumZ,
      anschaffungCent: CentZ.nonnegative(),
      nutzungsdauerMonate: z.number().int().positive().max(1200),
      methode: z.enum(['linear', 'gwg_sofort']),
      restwertCent: CentZ.nonnegative().default(0),
      abgangDatum: DatumZ.nullable().default(null),
      anschaffungsBuchungId: z.number().int().nullable().default(null),
      buchwertStartCent: CentZ.nonnegative().nullable().default(null),
      buchwertStartJahr: JahrZ.nullable().default(null),
    })
    .refine((a) => (a.buchwertStartCent === null) === (a.buchwertStartJahr === null), {
      message: 'Startbuchwert und Startjahr nur zusammen angeben',
      path: ['buchwertStartJahr'],
    }),
};

export const RueckstellungZ = { jahr: JahrZ, kstCent: CentZ.nonnegative(), solzCent: CentZ.nonnegative(), gewstCent: CentZ.nonnegative() };

export const EinstellungenZ = {
  eingabe: z.object({
    hebesatzProzent: z.number().min(0).max(2000),
    verlustvortragKstCent: CentZ.nonnegative(),
    verlustvortragGewstCent: CentZ.nonnegative(),
    verlustvortragStandJahr: JahrZ.nullable(),
  }),
};

export const StammdatenZ = {
  eingabe: z.object({
    firma: z.string().min(1).max(200),
    rechtsform: z.literal('GmbH').default('GmbH'),
    strasse: z.string().max(200).default(''),
    hausnummer: z.string().max(20).default(''),
    plz: z.string().max(5).regex(/^(\d{5})?$/, 'Postleitzahl hat fünf Ziffern').default(''),
    ort: z.string().max(100).default(''),
    registergericht: z.string().max(100).default(''),
    handelsregisternummer: z.string().max(50).default(''),
    bundesland: z.enum(BUNDESLAENDER).describe('Bundesland des Finanzamts; immer mitsenden'),
    steuernummer: z.string().max(20).default(''), // Form je Land prüft StammdatenSchema beim Schreiben
    finanzamt: z.string().max(100).default(''),
    ustId: z.string().max(11).regex(/^(DE\d{9})?$/, 'USt-IdNr. in der Form DE123456789').default(''),
    wirtschaftsId: z.string().max(20).regex(/^(DE\d{9}-\d{5})?$/, 'W-IdNr. in der Form DE123456789-00001').default(''),
    geschaeftsfuehrer: z.string().max(200).default(''),
    gesellschafter: z.string().max(500).default(''),
    steuerlicheBeratung: z.boolean().default(false),
    angabenUnterBilanz: z.string().max(2000).default(''),
  }),
};
