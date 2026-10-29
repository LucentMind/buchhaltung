import { tool } from '@anthropic-ai/claude-agent-sdk';
import { erzeugeZeilen, summeSeite, USTVA_ZEITRAEUME, type BuchungEingabe, type BuchungVorschau, type ZeileEingabe } from '@buchhaltung/shared';
import { z } from 'zod';
import { PortFehler, type BuchhaltungsPort } from '../port';
import { ausfuehren } from './ergebnis';
import { BuchungEingabeZ, DatumZ, JahrZ, KontoZ } from './schemas';

const NUR_LESEN = { annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } } as const;

/** Zeilen einer Eingabe mit Kontonamen und Belegnummer-Vorschlag; schreibt nichts. */
export function buchungVorschau(port: BuchhaltungsPort, eingabe: BuchungEingabe): BuchungVorschau {
  const zeilen: ZeileEingabe[] = eingabe.art === 'einfach'
    ? erzeugeZeilen({ richtung: eingabe.richtung, bruttoCent: eingabe.bruttoCent, finanzkonto: eingabe.finanzkonto, gegenkonto: eingabe.gegenkonto, steuerschluessel: eingabe.steuerschluessel, entgeltCent: eingabe.entgeltCent })
    : eingabe.zeilen;
  const sollCent = summeSeite(zeilen, 'soll');
  const habenCent = summeSeite(zeilen, 'haben');
  if (sollCent !== habenCent) throw new PortFehler('NICHT_AUSGEGLICHEN', `Buchung nicht ausgeglichen: Soll ${sollCent} Cent, Haben ${habenCent} Cent`);
  const namen = new Map(port.konten(false).map((k) => [k.nummer, k.name]));
  return {
    datum: eingabe.datum,
    belegnummer: eingabe.belegnummer ?? port.belegnummerVorschlag(eingabe.datum),
    text: eingabe.text,
    zeilen: zeilen.map((zl) => ({ ...zl, kontoName: namen.get(zl.konto) ?? '(unbekanntes Konto)' })),
    sollCent,
    habenCent,
  };
}

export function leseTools(port: BuchhaltungsPort) {
  return [
    tool('geschaeftsjahre', 'Alle Geschäftsjahre mit Status (offen, abgeschlossen, geaendert_nach_abschluss).', {}, async () => ausfuehren('geschaeftsjahre', () => port.geschaeftsjahre()), NUR_LESEN),
    tool('konten_liste', 'Kontenplan (SKR03). Mit suche wird nach Nummer oder Name gefiltert.', {
      nurAktive: z.boolean().default(true),
      suche: z.string().optional().describe('Teilstring von Nummer oder Name, z. B. "software" oder "49".'),
    }, async ({ nurAktive, suche }) => ausfuehren('konten_liste', () => {
      const alle = port.konten(nurAktive);
      const s = suche?.trim().toLowerCase();
      return s ? alle.filter((k) => k.nummer.includes(s) || k.name.toLowerCase().includes(s)) : alle;
    }), NUR_LESEN),
    tool('saldenliste', 'Summen- und Saldenliste eines Jahres (EB, Soll, Haben, Saldo je Konto; Soll positiv, Haben negativ).', { jahr: JahrZ }, async ({ jahr }) => ausfuehren('saldenliste', () => port.saldenliste(jahr)), NUR_LESEN),
    tool('kontenblatt', 'Alle Buchungen eines Kontos im Jahr mit laufendem Saldo.', { jahr: JahrZ, konto: KontoZ }, async ({ jahr, konto }) => ausfuehren('kontenblatt', () => port.kontenblatt(jahr, konto)), NUR_LESEN),
    tool('buchungen_suchen', 'Buchungen eines Jahres filtern. Ohne Filter die neuesten `limit` Buchungen.', {
      jahr: JahrZ,
      text: z.string().optional().describe('Teilstring im Buchungstext, ohne Groß-/Kleinschreibung.'),
      konto: KontoZ.optional().describe('Nur Buchungen mit einer Zeile auf diesem Konto.'),
      von: DatumZ.optional(),
      bis: DatumZ.optional(),
      betragCent: z.number().int().optional().describe('Genauer Betrag einer Zeile in Cent.'),
      limit: z.number().int().min(1).default(50),
    }, async ({ jahr, text, konto, von, bis, betragCent, limit }) => ausfuehren('buchungen_suchen', () => port.buchungenSuchen({ jahr, text, konto, von, bis, betragCent, limit: Math.min(limit, 200) })), NUR_LESEN),
    tool('buchung_lesen', 'Eine Buchung mit allen Zeilen und Belegen.', { id: z.number().int() }, async ({ id }) => ausfuehren('buchung_lesen', () => port.buchung(id)), NUR_LESEN),
    tool('belegnummer_vorschlag', 'Nächste freie Belegnummer (JJJJ-MM-NNN) für ein Datum.', { datum: DatumZ }, async ({ datum }) => ausfuehren('belegnummer_vorschlag', () => ({ belegnummer: port.belegnummerVorschlag(datum) })), NUR_LESEN),
    tool('buchung_vorschau', 'Zeigt, welche Zeilen eine Buchung erzeugen würde (Steuer-Split, Reverse Charge, Entgelt), mit Kontonamen und Belegnummer. Schreibt nichts. Vor jedem buchung_erstellen aufrufen.',
      BuchungEingabeZ, async ({ eingabe }) => ausfuehren('buchung_vorschau', () => buchungVorschau(port, eingabe as BuchungEingabe)), NUR_LESEN),
    tool('dashboard', 'Kontostände, Jahresergebnis, offene Klärungen, Anzahl Prüfungen.', { jahr: JahrZ }, async ({ jahr }) => ausfuehren('dashboard', () => port.dashboard(jahr)), NUR_LESEN),
    tool('pruefungen', 'Plausibilitätsprüfungen des Jahres mit Code, Grad (fehler/hinweis), Bereich (laufend: jetzt beheben; abschluss: erst beim Jahresabschluss), Text, betroffener Buchung oder Konto.', { jahr: JahrZ }, async ({ jahr }) => ausfuehren('pruefungen', () => port.pruefungen(jahr)), NUR_LESEN),
    tool('abschluss_status', 'Status des Abschlussablaufs: Schritte (offen/aktuell/veraltet/entfaellt) mit Soll-Buchungen, Steuerherleitung, abschliessbar und Gründe.', { jahr: JahrZ }, async ({ jahr }) => ausfuehren('abschluss_status', () => port.abschlussStatus(jahr)), NUR_LESEN),
    tool('auswertung', 'Bilanz, GuV, Umsatzsteuer-Übersicht oder Anlagenspiegel eines Jahres.', { jahr: JahrZ, art: z.enum(['bilanz', 'guv', 'ust', 'anlagenspiegel']) }, async ({ jahr, art }) => ausfuehren('auswertung', () => port.auswertung(jahr, art)), NUR_LESEN),
    tool('vorlagen_liste', 'Buchungsvorlagen (Name, Gegenkonto, Finanzkonto, Richtung, Steuerschlüssel, Import-Regex).', {}, async () => ausfuehren('vorlagen_liste', () => port.vorlagen()), NUR_LESEN),
    tool('anlagen_liste', 'Anlagegüter mit Konten, Anschaffung, Nutzungsdauer, Methode.', {}, async () => ausfuehren('anlagen_liste', () => port.anlagen()), NUR_LESEN),
    tool('afa_plan', 'AfA-Plan einer Anlage je Jahr bis einschließlich bisJahr.', { anlageId: z.number().int(), bisJahr: JahrZ }, async ({ anlageId, bisJahr }) => ausfuehren('afa_plan', () => port.afaPlan(anlageId, bisJahr)), NUR_LESEN),
    tool('klaerung_liste', 'Klärungsliste (ungeklärte Zeilen aus Bank-Import und Migration) mit Vorschlägen.', { status: z.enum(['offen', 'erledigt']).default('offen') }, async ({ status }) => ausfuehren('klaerung_liste', () => port.klaerungen(status)), NUR_LESEN),
    tool('fristen', 'Steuer- und Offenlegungsfristen eines Jahres mit Fälligkeit und Erledigt-Status.', { jahr: JahrZ }, async ({ jahr }) => ausfuehren('fristen', () => port.fristen(jahr)), NUR_LESEN),
    tool('ustva', 'Umsatzsteuer-Voranmeldung: ohne zeitraum die Jahresübersicht (Einstellung, Zeiträume mit Status und Kz 83, Abgleich mit Jahreswerten und Konten 1780/1781/1790); mit zeitraum (01–12 Monate, 41–44 Quartale) die Kennzahlen mit Herleitung, Übermittlungen und Abweichungen. Markieren und Einstellungen macht nur der Benutzer.', {
      jahr: JahrZ,
      zeitraum: z.enum(USTVA_ZEITRAEUME).optional(),
    }, async ({ jahr, zeitraum }) => ausfuehren('ustva', () => port.ustva(jahr, zeitraum)), NUR_LESEN),
    tool('protokoll', 'Änderungsprotokoll (Änderungen in gesperrten Jahren, Entsperrungen, Abschlüsse, Aktionen des Assistenten).', { jahr: JahrZ.optional(), limit: z.number().int().min(1).max(200).default(50) }, async ({ jahr, limit }) => ausfuehren('protokoll', () => port.protokoll(jahr, limit)), NUR_LESEN),
    tool('einstellungen_lesen', 'Steuerparameter: Hebesatz, steuerliche Verlustvorträge, Standjahr.', {}, async () => ausfuehren('einstellungen_lesen', () => port.einstellungen()), NUR_LESEN),
    tool('stammdaten_lesen', 'Stammdaten der Gesellschaft (Firma, Anschrift, Register, Steuernummer, USt-IdNr., Geschäftsführung).', {}, async () => ausfuehren('stammdaten_lesen', () => port.stammdaten()), NUR_LESEN),
    tool('anhaenge_liste', 'Dateien, die der Benutzer in dieser Unterhaltung hochgeladen hat, mit Pfad zum Lesen über das Werkzeug Read.', {}, async () => ausfuehren('anhaenge_liste', () => port.anhaenge()), NUR_LESEN),
  ];
}
