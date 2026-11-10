import type { AbschlussSchritt, AfaJahr, Anlage, Ausfuellhilfe, BankimportProfil, Bilanz, Buchung, Einstellungen, ElsterArt, FristArt, Geschaeftsjahr, GeschaeftsjahrStatus, Guv, Konto, KontoSaldo, KontoTyp, Stammdaten, SteuerschluesselCode, UstvaDetail, UstvaFristArt, UstvaJahresuebersicht, UstvaZeitraum, Vorlage, ZeileEingabe } from '@buchhaltung/shared';
import type { TaxonomiePosition } from '@buchhaltung/shared/taxonomie';
import { useQuery } from '@tanstack/react-query';
import { api } from './client';

export interface Kontostand { konto: string; name: string; saldoCent: number }
export interface Dashboard { jahr: number; kontostaende: Kontostand[]; ergebnisCent: number; jahre: Geschaeftsjahr[]; offeneKlaerungen: number; belegeImEingang: number; ueberfaelligeRechnungen: { anzahl: number; summeCent: number }; pruefungen: { fehler: number; hinweise: number }; abschlussFehler: number; ergebnisuebernahmeJahre: number[] }
export interface SaldenlisteZeile { konto: string; name: string; typ: Konto['typ']; ebCent: number; sollCent: number; habenCent: number; saldoCent: number }
export interface KontenblattZeile { buchungId: number; datum: string; belegnummer: string; text: string; sollCent: number; habenCent: number; laufendCent: number }
export interface Kontenblatt { konto: string; name: string; typ: Konto['typ']; ebCent: number; zeilen: KontenblattZeile[]; schlussCent: number }
export interface ProtokollEintrag { id: number; zeitpunkt: string; jahr: number; buchungId: number | null; aktion: string; vorher: unknown; nachher: unknown; begruendung: string | null }
export interface KlaerungEintrag { id: number; quelle: string; quelleReferenz: string | null; datum: string | null; betragCent: number | null; text: string; vorschlagKonto: string | null; vorschlagGegenkonto: string | null; vorschlagSteuerschluessel: string | null; hinweis: string | null; status: 'offen' | 'erledigt' }
export interface AnlagenspiegelZeile { anlageId: number; bezeichnung: string; konto: string; anschaffungDatum: string; anschaffungCent: number; zugangCent: number; abgangCent: number; buchwertBeginnCent: number; afaKumuliertBeginnCent: number; afaJahrCent: number; afaKumuliertEndeCent: number; buchwertEndeCent: number }
export interface UstUmsatz { code: 'UST19' | 'UST7' | 'FREI'; satzProzent: number; nettoCent: number; steuerCent: number }
export interface UstUebersicht { jahr: number; umsaetze: UstUmsatz[]; umsatzsteuerCent: number; vorsteuerCent: number; igErwerbSteuerCent: number; reverseCharge: { eu: { nettoCent: number; steuerCent: number }; drittland: { nettoCent: number; steuerCent: number } }; vorauszahlungenCent: number; zahllastCent: number; verrechnetCent: number; konten: KontoSaldo[] }

export const useGeschaeftsjahre = () => useQuery({ queryKey: ['geschaeftsjahre'], queryFn: () => api<Geschaeftsjahr[]>('/geschaeftsjahre') });
export const useDashboard = (jahr: number) => useQuery({ queryKey: ['dashboard', jahr], queryFn: () => api<Dashboard>(`/dashboard?jahr=${jahr}`) });
export const useBuchungen = (jahr: number) => useQuery({ queryKey: ['buchungen', jahr], queryFn: () => api<Buchung[]>(`/buchungen?jahr=${jahr}`) });
export const useSaldenliste = (jahr: number) => useQuery({ queryKey: ['saldenliste', jahr], queryFn: () => api<SaldenlisteZeile[]>(`/auswertungen/saldenliste?jahr=${jahr}`) });
export const useKontenblatt = (jahr: number, konto: string | null) =>
  useQuery({ queryKey: ['kontenblatt', jahr, konto], queryFn: () => api<Kontenblatt>(`/auswertungen/kontenblatt?jahr=${jahr}&konto=${konto}`), enabled: konto !== null });
export const useKonten = (nurAktive = true) => useQuery({ queryKey: ['konten', nurAktive], queryFn: () => api<Konto[]>(`/konten${nurAktive ? '?aktiv=1' : ''}`) });
export const useProtokoll = (jahr?: number) => useQuery({ queryKey: ['protokoll', jahr ?? 'alle'], queryFn: () => api<ProtokollEintrag[]>(`/protokoll${jahr ? `?jahr=${jahr}` : ''}`) });
export const useKlaerung = () => useQuery({ queryKey: ['klaerung'], queryFn: () => api<KlaerungEintrag[]>('/klaerung?status=offen') });

export interface AnpassungsPosition { konto: string; name: string; ebCent: number; berechnetCent: number; differenzCent: number }
export interface AnpassungsVorschlag { abschlussJahr: number; datum: string; text: string; gegenkonto: string; positionen: AnpassungsPosition[]; zeilen: { konto: string; seite: 'soll' | 'haben'; betragCent: number }[] }
export const useAnpassungsvorschlag = () => useQuery({ queryKey: ['anpassungsvorschlag'], queryFn: () => api<AnpassungsVorschlag | null>('/migration/anpassungsvorschlag') });

export const useVorlagen = () => useQuery({ queryKey: ['vorlagen'], queryFn: () => api<Vorlage[]>('/vorlagen') });
export const useAnlagen = () => useQuery({ queryKey: ['anlagen'], queryFn: () => api<Anlage[]>('/anlagen') });
export const useAfaPlan = (id: number | null, bis: number) =>
  useQuery({ queryKey: ['afa-plan', id, bis], queryFn: () => api<AfaJahr[]>(`/anlagen/${id}/afa-plan?bis=${bis}`), enabled: id !== null });
export const useAnlagenspiegel = (jahr: number) => useQuery({ queryKey: ['anlagenspiegel', jahr], queryFn: () => api<AnlagenspiegelZeile[]>(`/auswertungen/anlagenspiegel?jahr=${jahr}`) });
export const useBilanz = (jahr: number, aktiv = true) => useQuery({ queryKey: ['bilanz', jahr], queryFn: () => api<Bilanz>(`/auswertungen/bilanz?jahr=${jahr}`), enabled: aktiv });
export const useGuv = (jahr: number, aktiv = true) => useQuery({ queryKey: ['guv', jahr], queryFn: () => api<Guv>(`/auswertungen/guv?jahr=${jahr}`), enabled: aktiv });
export const useUst = (jahr: number) => useQuery({ queryKey: ['ust', jahr], queryFn: () => api<UstUebersicht>(`/auswertungen/ust?jahr=${jahr}`) });

export interface FristEintrag { jahr: number; art: FristArt | UstvaFristArt; name: string; faelligAm: string; erledigtAm: string | null; notiz: string; ueberfaellig: boolean; hinweis: string | null; zeitraum?: UstvaZeitraum | null; ziel?: string | null }
export interface ExportDatei { name: string; groesseBytes: number; geaendertAm: string }
export interface EbilanzKonto { konto: string; name: string; typ: KontoTyp; saldoCent: number; position: string | null; teil: 'bilanz' | 'guv' }
export interface EbilanzPruefung { jahr: number; version: string; status: 'E' | 'V'; fehler: { code: string; text: string; konto?: string }[]; warnungen: string[]; konten: EbilanzKonto[] }
export interface Skr03Treffer { nummer: string; name: string; typVorschlag: KontoTyp; taxonomieVorschlag: string | null; angelegt: boolean }

export const useStammdaten = () => useQuery({ queryKey: ['stammdaten'], queryFn: () => api<Stammdaten>('/stammdaten') });
export const useFristen = () => useQuery({ queryKey: ['fristen'], queryFn: () => api<FristEintrag[]>('/fristen') });
export const useExportDateien = () => useQuery({ queryKey: ['exporte'], queryFn: () => api<ExportDatei[]>('/exporte') });
export const useEbilanzPruefung = (jahr: number) => useQuery({ queryKey: ['ebilanz', jahr], queryFn: () => api<EbilanzPruefung>(`/exporte/ebilanz/${jahr}`) });
export const useAusfuellhilfe = (art: ElsterArt, jahr: number) => useQuery({ queryKey: ['elster', art, jahr], queryFn: () => api<Ausfuellhilfe>(`/elster/${art}/${jahr}`) });
export const useUstva = (jahr: number) => useQuery({ queryKey: ['ustva', jahr], queryFn: () => api<UstvaJahresuebersicht>(`/ustva/${jahr}`) });
export const useUstvaZeitraum = (jahr: number, zeitraum: UstvaZeitraum | null) =>
  useQuery({ queryKey: ['ustva', jahr, zeitraum], queryFn: () => api<UstvaDetail>(`/ustva/${jahr}/${zeitraum}`), enabled: zeitraum !== null });
export const useTaxonomieSuche = (version: string, suche: string) =>
  useQuery({ queryKey: ['taxonomie', version, suche], queryFn: () => api<TaxonomiePosition[]>(`/taxonomie/${version}?suche=${encodeURIComponent(suche)}`), enabled: suche.trim().length >= 2 });
export const useTaxonomieBezeichnungen = (version: string | undefined) =>
  useQuery({ queryKey: ['taxonomie-bezeichnungen', version], queryFn: () => api<Record<string, string>>(`/taxonomie/${version}/bezeichnungen`), enabled: version !== undefined, staleTime: Infinity });
export const useSkr03Suche = (suche: string) =>
  useQuery({ queryKey: ['skr03', suche], queryFn: () => api<Skr03Treffer[]>(`/skr03?suche=${encodeURIComponent(suche)}`), enabled: suche.trim().length >= 2 });

/** Alle Query-Keys, die sich nach einer Buchungsänderung ändern können. */
export const BUCHUNGS_KEYS = ['buchungen', 'saldenliste', 'kontenblatt', 'dashboard', 'protokoll', 'geschaeftsjahre', 'anpassungsvorschlag', 'bilanz', 'guv', 'ust', 'anlagenspiegel', 'abschluss', 'pruefungen', 'ergebnisuebernahme', 'kontoauszug-saldo', 'klaerung', 'ebilanz', 'elster', 'fristen', 'ustva', 'belegeingang', 'projektauswertung', 'projektdetail', 'projekt-buchungen'] as const;

export interface CsvErkennung { trennzeichen: ';' | ',' | '\t'; kodierung: 'utf-8' | 'windows-1252'; kopfzeilenUeberspringen: number; kopfzeile: string[]; zeilen: string[][]; zeilenGesamt: number }
export interface VorschauZeile { nr: number; datum: string | null; betragCent: number | null; text: string; saldoCent: number | null; gegenpartei: string; entgeltCent: number; notiz: string; vorschlag: { quelle: 'vorlage' | 'historie' | 'land' | 'rechnung' | 'kunde'; vorlageId: number | null; name: string; gegenkonto: string | null; steuerschluessel: SteuerschluesselCode; rechnung?: { stufe: 'sicher' | 'wahrscheinlich'; kundeId: number; teile: { rechnungId: number; nummer: string; betragCent: number }[]; gruende: string[] }; kundeId?: number } | null; duplikat: boolean; moeglichesDuplikat: string | null; fehler: string | null }
export interface UebernahmeErgebnis { gebucht: number; klaerung: number; uebersprungen: number; saldoGespeichert: boolean; belegeSicher: number }
export interface KontoauszugSaldo { id: number; konto: string; datum: string; saldoCent: number }
export const useBankimportProfile = () => useQuery({ queryKey: ['bankimport-profile'], queryFn: () => api<BankimportProfil[]>('/bankimport/profile') });
export const useKontoauszugSalden = (jahr: number) => useQuery({ queryKey: ['kontoauszug-saldo', jahr], queryFn: () => api<KontoauszugSaldo[]>(`/kontoauszug-saldo?jahr=${jahr}`) });

export type SchrittStatus = 'offen' | 'aktuell' | 'veraltet' | 'entfaellt';
export type SchrittName = AbschlussSchritt;
export interface SollBuchung { datum: string; text: string; zeilen: ZeileEingabe[]; notiz?: string }
export interface SchrittInfo { schritt: SchrittName; status: SchrittStatus; buchungen: Buchung[]; soll: SollBuchung[]; hinweis: string | null }
export interface Pruefung { code: string; grad: 'fehler' | 'hinweis'; bereich: 'laufend' | 'abschluss'; text: string; buchungId?: number; konto?: string }
export interface SteuerKette { jahr: number; ergebnisCent: number; nichtAbziehbarCent: number; steuerlichesErgebnisCent: number; zvECent: number; kstCent: number; solzCent: number; gewstCent: number; verlustvortragKstNeuCent: number; verlustvortragGewstNeuCent: number }
export interface Steuerbetraege { kstCent: number; solzCent: number; gewstCent: number }
export interface SteuerHerleitung {
  jahr: number; einstellungen: Einstellungen; gueltig: boolean; vortragKstVorCent: number; vortragGewstVorCent: number; ergebnisCent: number; nichtAbziehbarCent: number;
  steuern: { steuerlichesErgebnisCent: number; kst: { verlustabzugCent: number; zvECent: number; steuerCent: number; solzCent: number; verlustvortragNeuCent: number }; gewst: { verlustabzugCent: number; gewerbeertragCent: number; messbetragCent: number; steuerCent: number; verlustvortragNeuCent: number }; summeCent: number };
  vorauszahlungen: Steuerbetraege; rueckstellung: Steuerbetraege; erstattung: Steuerbetraege; ueberschrieben: Steuerbetraege | null;
  kette: SteuerKette[]; hinweise: string[];
}
export interface AbschlussStatus { jahr: number; status: GeschaeftsjahrStatus; schritte: SchrittInfo[]; pruefungen: Pruefung[]; steuern: SteuerHerleitung; bilanz: Bilanz; guv: Guv; abschliessbar: boolean; gruende: string[] }
export interface UebernahmeJahr { jahr: number; status: GeschaeftsjahrStatus; ergebnisCent: number }
export const useAbschlussStatus = (jahr: number) => useQuery({ queryKey: ['abschluss', jahr], queryFn: () => api<AbschlussStatus>(`/geschaeftsjahre/${jahr}/abschluss`) });
export const useEinstellungen = () => useQuery({ queryKey: ['einstellungen'], queryFn: () => api<Einstellungen>('/einstellungen') });
export const useErgebnisuebernahme = () => useQuery({ queryKey: ['ergebnisuebernahme'], queryFn: () => api<UebernahmeJahr[]>('/migration/ergebnisuebernahme') });
