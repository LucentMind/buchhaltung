import type { Cent } from './geld';
import { steuerSplit } from './geld';
import type { EinfacheBuchungEingabe, ZeileEingabe } from './schemas';
import { istSelbstberechnend, steuerschluesselNachCode } from './steuerschluessel';

export type Seite = 'soll' | 'haben';
export interface Posten {
  seite: Seite;
  betragCent: Cent;
}
type ZeilenKern = Omit<EinfacheBuchungEingabe, 'art' | 'datum' | 'text' | 'belegnummer' | 'notiz' | 'vorlageId'>;

export class BuchungNichtAusgeglichenFehler extends Error {
  constructor(
    public readonly sollCent: Cent,
    public readonly habenCent: Cent,
  ) {
    super(`Buchung nicht ausgeglichen: Soll ${sollCent} Cent, Haben ${habenCent} Cent`);
    this.name = 'BuchungNichtAusgeglichenFehler';
  }
}

/** Fachlich unzulässige Eingabe für die Zeilenbildung (z. B. Reverse Charge bei einer Einnahme); der Server antwortet mit 400. */
export class ZeilenFehler extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZeilenFehler';
  }
}

/** Konto für abgespaltene Bankentgelte (Auslandseinsatzentgelt). */
export const ENTGELT_KONTO = '4970';

/**
 * Baut aus einer einfachen Eingabe (Brutto, Gegenkonto, Steuerschlüssel) die Buchungszeilen.
 * Ein Entgelt (nur Ausgaben) wird vorab abgezogen und als eigene Zeile auf 4970 gebucht.
 * Selbstberechnende Schlüssel buchen den Betrag voll auf das Gegenkonto und zusätzlich Vorsteuer und Umsatzsteuer in gleicher Höhe.
 */
export function erzeugeZeilen(e: ZeilenKern): ZeileEingabe[] {
  const schluessel = steuerschluesselNachCode(e.steuerschluessel);
  const entgeltCent = e.entgeltCent ?? 0;
  if (entgeltCent < 0 || entgeltCent >= e.bruttoCent) throw new ZeilenFehler('Entgelt muss kleiner als der Betrag sein');
  if (entgeltCent > 0 && e.richtung !== 'ausgabe') throw new ZeilenFehler('Ein Entgelt gibt es nur bei Ausgaben');
  const sachSeite: Seite = e.richtung === 'ausgabe' ? 'soll' : 'haben';
  const finanzSeite: Seite = e.richtung === 'ausgabe' ? 'haben' : 'soll';
  const betragCent = e.bruttoCent - entgeltCent;
  const zeilen: ZeileEingabe[] = [];
  if (istSelbstberechnend(schluessel)) {
    if (e.richtung !== 'ausgabe') throw new ZeilenFehler(`${schluessel.bezeichnung} gibt es nur bei Ausgaben`);
    const steuerCent = Math.round((betragCent * schluessel.satzProzent) / 100);
    zeilen.push({ konto: e.gegenkonto, seite: 'soll', betragCent, steuerschluessel: e.steuerschluessel, erzeugtDurchSteuer: false });
    if (steuerCent > 0) {
      zeilen.push(
        { konto: schluessel.steuerkonto!, seite: 'soll', betragCent: steuerCent, steuerschluessel: null, erzeugtDurchSteuer: true },
        { konto: schluessel.umsatzsteuerkonto!, seite: 'haben', betragCent: steuerCent, steuerschluessel: null, erzeugtDurchSteuer: true },
      );
    }
  } else {
    const { nettoCent, steuerCent } = steuerSplit(betragCent, schluessel.satzProzent);
    zeilen.push({ konto: e.gegenkonto, seite: sachSeite, betragCent: nettoCent, steuerschluessel: e.steuerschluessel, erzeugtDurchSteuer: false });
    if (steuerCent > 0) {
      if (!schluessel.steuerkonto) {
        throw new Error(`Steuerschlüssel ${e.steuerschluessel} hat einen Steueranteil, aber kein Steuerkonto`);
      }
      zeilen.push({ konto: schluessel.steuerkonto, seite: sachSeite, betragCent: steuerCent, steuerschluessel: null, erzeugtDurchSteuer: true });
    }
  }
  if (entgeltCent > 0) zeilen.push({ konto: ENTGELT_KONTO, seite: 'soll', betragCent: entgeltCent, steuerschluessel: null, erzeugtDurchSteuer: false });
  zeilen.push({ konto: e.finanzkonto, seite: finanzSeite, betragCent: e.bruttoCent, steuerschluessel: null, erzeugtDurchSteuer: false });
  return zeilen;
}

export function summeSeite<Z extends Posten>(zeilen: readonly Z[], seite: Seite): Cent {
  return zeilen.filter((z) => z.seite === seite).reduce((s, z) => s + z.betragCent, 0);
}

export function pruefeAusgeglichen<Z extends Posten>(zeilen: readonly Z[]): void {
  if (zeilen.length < 2) throw new Error('Eine Buchung braucht mindestens zwei Zeilen');
  const soll = summeSeite(zeilen, 'soll');
  const haben = summeSeite(zeilen, 'haben');
  if (soll !== haben) throw new BuchungNichtAusgeglichenFehler(soll, haben);
}
