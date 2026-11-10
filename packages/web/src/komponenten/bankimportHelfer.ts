import { ENTGELT_KONTO, formatEuro, type BankimportUebernehmen, type BankimportZeileEingabe, type SteuerschluesselCode } from '@buchhaltung/shared';
import type { VorschauZeile } from '../api/hooks';

export interface ZeilenAuswahl {
  nr: number;
  aktion: 'buchen' | 'klaerung' | 'ueberspringen';
  gegenkonto: string;
  steuerschluessel: SteuerschluesselCode;
  vorlageId: number | null;
  /** undefined: Projekt der Vorlage (setzt der Server); null: allgemein. */
  projektId?: number | null;
}

/** Standardaktion je Zeile: Duplikat oder Lesefehler überspringen, mögliches Duplikat klären (mit Vorschlag), Vorschlag mit Konto buchen, sonst Klärung. */
export function vorbelegung(vorschau: VorschauZeile[]): ZeilenAuswahl[] {
  return vorschau.map((z) => {
    if (z.fehler !== null || z.duplikat) return { nr: z.nr, aktion: 'ueberspringen', gegenkonto: '', steuerschluessel: 'KEIN', vorlageId: null };
    // Gleicher Tag und Betrag wie eine vorhandene Buchung anderer Herkunft: der Benutzer entscheidet in der Klärung.
    if (z.moeglichesDuplikat) return { nr: z.nr, aktion: 'klaerung', gegenkonto: z.vorschlag?.gegenkonto ?? '', steuerschluessel: z.vorschlag?.steuerschluessel ?? 'KEIN', vorlageId: z.vorschlag?.vorlageId ?? null };
    if (z.vorschlag?.rechnung && z.vorschlag.rechnung.stufe !== 'sicher') return { nr: z.nr, aktion: 'klaerung', gegenkonto: '1400', steuerschluessel: 'KEIN', vorlageId: null };
    // Kunde mit offenen Rechnungen ohne Rechnungstreffer: nicht als Erlös buchen, sondern in der Klärung zuordnen.
    if (z.vorschlag?.quelle === 'kunde') return { nr: z.nr, aktion: 'klaerung', gegenkonto: '', steuerschluessel: 'KEIN', vorlageId: null };
    if (z.vorschlag?.gegenkonto) return { nr: z.nr, aktion: 'buchen', gegenkonto: z.vorschlag.gegenkonto, steuerschluessel: z.vorschlag.steuerschluessel, vorlageId: z.vorschlag.vorlageId };
    return { nr: z.nr, aktion: 'klaerung', gegenkonto: '', steuerschluessel: z.vorschlag?.steuerschluessel ?? 'KEIN', vorlageId: null };
  });
}

/** Text der Hinweisspalte: Lesefehler, Duplikat oder Quelle des Vorschlags, Entgelt und ähnliche Buchung. */
export function hinweisText(z: VorschauZeile): string {
  if (z.fehler) return z.fehler;
  if (z.duplikat) return 'bereits gebucht';
  const teile: string[] = [];
  if (z.vorschlag) {
    if (z.vorschlag.quelle === 'vorlage') teile.push(`Vorlage ${z.vorschlag.name}`);
    else if (z.vorschlag.quelle === 'historie' || z.vorschlag.quelle === 'rechnung' || z.vorschlag.quelle === 'kunde') teile.push(z.vorschlag.name);
    else teile.push(`${z.vorschlag.name}: ${z.vorschlag.steuerschluessel}`);
  }
  if (z.entgeltCent > 0) teile.push(`davon Entgelt ${formatEuro(z.entgeltCent)} → ${ENTGELT_KONTO}`);
  if (z.moeglichesDuplikat) teile.push(`ähnlich Beleg ${z.moeglichesDuplikat}`);
  return teile.join(' · ');
}

/** „Zeilen mit Konto buchen“: Klärungszeilen mit Gegenkonto werden gebucht, außer mögliche Duplikate und Zahlungen von Kunden mit offenen Rechnungen; die bleiben in der Klärung. */
export function klaerungenMitKontoBuchen(vorschau: VorschauZeile[], auswahl: ZeilenAuswahl[]): ZeilenAuswahl[] {
  return auswahl.map((a) => {
    if (a.aktion !== 'klaerung' || !a.gegenkonto) return a;
    const z = vorschau.find((x) => x.nr === a.nr);
    if (z?.moeglichesDuplikat || z?.vorschlag?.rechnung?.stufe === 'wahrscheinlich' || z?.vorschlag?.quelle === 'kunde') return a;
    return { ...a, aktion: 'buchen' };
  });
}

export function zuUebernahme(vorschau: VorschauZeile[], auswahl: ZeilenAuswahl[], profilId: number, saldoSpeichern: boolean, guvKonten: Set<string> = new Set()): BankimportUebernehmen {
  const zeilen: BankimportZeileEingabe[] = [];
  for (const z of vorschau) {
    if (z.fehler !== null || z.datum === null || z.betragCent === null) continue;
    const a = auswahl.find((x) => x.nr === z.nr);
    if (!a) continue;
    zeilen.push({
      datum: z.datum, betragCent: z.betragCent, text: z.text, gegenkonto: a.gegenkonto || null, steuerschluessel: a.steuerschluessel, vorlageId: a.vorlageId, aktion: a.aktion,
      ...(z.vorschlag?.rechnung && a.aktion === 'buchen' && a.gegenkonto === '1400'
        ? { kundeId: z.vorschlag.rechnung.kundeId, rechnungen: z.vorschlag.rechnung.teile.map((t) => ({ rechnungId: t.rechnungId, betragCent: t.betragCent })) }
        : {}),
      ...(a.projektId !== undefined && guvKonten.has(a.gegenkonto) ? { projektId: a.projektId } : {}),
      entgeltCent: z.entgeltCent, ...(z.notiz ? { notiz: z.notiz } : {}),
    });
  }
  let saldo: BankimportUebernehmen['saldo'] = null;
  if (saldoSpeichern) {
    const letzte = tagesendZeile(vorschau);
    if (letzte) saldo = { datum: letzte.datum!, saldoCent: letzte.saldoCent! };
  }
  return { profilId, zeilen, saldo };
}

/** Zeile mit dem Tagesendsaldo des letzten Datums: die Zeile, von deren Saldo keine andere Zeile desselben Tages ausgeht
 *  (unabhängig von der Sortierung der Datei); ist das nicht eindeutig, die Zeile mit der höchsten Zeilennummer. */
function tagesendZeile(vorschau: VorschauZeile[]): VorschauZeile | undefined {
  const mitSaldo = vorschau.filter((z) => z.datum !== null && z.saldoCent !== null).sort((a, b) => (a.datum! < b.datum! ? -1 : a.datum! > b.datum! ? 1 : a.nr - b.nr));
  const letzte = mitSaldo.at(-1);
  if (!letzte) return undefined;
  const amTag = mitSaldo.filter((z) => z.datum === letzte.datum);
  const enden = amTag.filter((r) => !amTag.some((s) => s !== r && s.betragCent !== null && s.saldoCent! - s.betragCent === r.saldoCent));
  return enden.length === 1 ? enden[0] : letzte;
}
