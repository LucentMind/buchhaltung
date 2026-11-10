import type {
  AbschlussSchritt, AfaJahr, Anlage, AnlageEingabe, BelegInfo, Buchung, BuchungEingabe, Einstellungen, FristArt, Geschaeftsjahr, Konto,
  KontoEingabe, RueckstellungEingabe, Stammdaten, UstvaZeitraum, Vorlage, VorlageEingabe,
} from '@buchhaltung/shared';

/** Fachlicher Fehler aus der Buchhaltung; der Server bildet AppFehler und Zod-Fehler darauf ab. */
export class PortFehler extends Error {
  constructor(
    public readonly code: string,
    nachricht: string,
    public readonly status = 400,
    public readonly details?: unknown,
  ) {
    super(nachricht);
    this.name = 'PortFehler';
  }
}

export function istPortFehler(e: unknown): e is PortFehler {
  return e instanceof PortFehler || (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'PortFehler');
}

/** Im Chat hochgeladene Datei; `pfad` ist der absolute Pfad im Arbeitsordner, den das SDK mit `Read` lesen darf. */
export interface AnhangInfo {
  id: number;
  dateiname: string;
  mime: 'application/pdf' | 'image/png' | 'image/jpeg';
  groesseBytes: number;
  pfad: string;
  belegSha256: string | null;
}

export interface BuchungsSuche {
  jahr: number;
  text?: string;
  konto?: string;
  von?: string;
  bis?: string;
  betragCent?: number;
  limit: number;
}

export type AuswertungArt = 'bilanz' | 'guv' | 'ust' | 'anlagenspiegel';

/**
 * Alles, was die Tools von der Buchhaltung brauchen. Eine Instanz gilt für eine Unterhaltung
 * (kennt deren Anhänge und die Protokoll-Begründung). Ergebnisse ohne shared-Typ sind JSON-serialisierbar
 * und gehen unverändert an das Modell.
 */
export interface BuchhaltungsPort {
  // lesend
  geschaeftsjahre(): Geschaeftsjahr[];
  konten(nurAktive: boolean): Konto[];
  saldenliste(jahr: number): unknown;
  kontenblatt(jahr: number, konto: string): unknown;
  buchungenSuchen(suche: BuchungsSuche): Buchung[];
  buchung(id: number): Buchung;
  belegnummerVorschlag(datum: string): string;
  dashboard(jahr: number): unknown;
  pruefungen(jahr: number): unknown;
  abschlussStatus(jahr: number): unknown;
  auswertung(jahr: number, art: AuswertungArt): unknown;
  vorlagen(): Vorlage[];
  anlagen(): Anlage[];
  afaPlan(anlageId: number, bisJahr: number): AfaJahr[];
  klaerungen(status: 'offen' | 'erledigt'): unknown;
  fristen(jahr: number): unknown;
  /** Voranmeldung: ohne Zeitraum die Jahresübersicht, mit Zeitraum Kennzahlen, Übermittlungen und Abweichungen. */
  ustva(jahr: number, zeitraum?: UstvaZeitraum): unknown;
  protokoll(jahr: number | undefined, limit: number): unknown;
  einstellungen(): Einstellungen;
  stammdaten(): Stammdaten;
  anhaenge(): AnhangInfo[];
  rechnungen(filter: { status?: 'entwurf' | 'offen' | 'ueberfaellig' | 'bezahlt' | 'storniert'; kundeId?: number }): unknown;
  rechnung(id: number): unknown;
  /** Offene Posten zum Stichtag; ohne Angabe heute. */
  offenePosten(stichtag?: string): unknown;
  kunden(): unknown;
  artikel(): unknown;
  projekte(): unknown;
  projektauswertung(jahr: number, modus: 'jahr' | 'kumuliert', projektId?: number): unknown;
  projektZuordnen(buchungIds: number[], projektId: number | null): unknown;
  /** Heutiger Kalendertag (JJJJ-MM-TT) der Anwendung, wie in der Kontextzeile; nicht der UTC-Tag. */
  heute(): string;
  // schreibend
  buchungErstellen(eingabe: BuchungEingabe): Buchung;
  buchungAendern(id: number, eingabe: BuchungEingabe): Buchung;
  buchungStornieren(id: number, datum?: string): Buchung;
  buchungLoeschen(id: number): void;
  belegAnhaengen(buchungId: number, anhangId: number): BelegInfo[];
  belegEntfernen(buchungId: number, sha256: string): BelegInfo[];
  kontoAnlegen(eingabe: KontoEingabe): Konto;
  kontoAendern(nummer: string, eingabe: KontoEingabe): Konto;
  vorlageAnlegen(eingabe: VorlageEingabe): Vorlage;
  vorlageAendern(id: number, eingabe: VorlageEingabe): Vorlage;
  vorlageLoeschen(id: number): void;
  anlageAnlegen(eingabe: AnlageEingabe): Anlage;
  anlageAendern(id: number, eingabe: AnlageEingabe): Anlage;
  anlageLoeschen(id: number): void;
  klaerungErledigen(id: number): void;
  abschlussSchrittErzeugen(jahr: number, schritt: AbschlussSchritt): Buchung[];
  rueckstellungSetzen(jahr: number, werte: RueckstellungEingabe): Buchung[];
  jahrAbschliessen(jahr: number): Geschaeftsjahr;
  fristErledigt(jahr: number, art: FristArt, erledigtAm: string | null, notiz: string): void;
  einstellungenSchreiben(eingabe: Einstellungen): Einstellungen;
  stammdatenSchreiben(teil: Partial<Stammdaten>): Stammdaten;
  rechnungEntwurfAnlegen(eingabe: unknown): unknown;
  rechnungEntwurfAendern(id: number, eingabe: unknown): unknown;
  kundeAnlegen(eingabe: unknown): unknown;
}
