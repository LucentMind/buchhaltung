import type { Cent } from './geld';

export interface SteuerEingabe {
  /** Handelsrechtliches Jahresergebnis (Ertrag minus Aufwand, inklusive gebuchter Steuern). */
  ergebnisCent: Cent;
  /** Nicht abziehbare Betriebsausgaben des Jahres: Körperschaftsteuer, Solidaritätszuschlag, Gewerbesteuer. */
  nichtAbziehbarCent: Cent;
  verlustvortragKstCent: Cent;
  verlustvortragGewstCent: Cent;
  hebesatzProzent: number;
  /** Veranlagungsjahr; bestimmt den Prozentsatz der Mindestbesteuerung bei der Körperschaftsteuer. */
  jahr: number;
}

export interface SteuerTeil {
  verlustabzugCent: Cent;
  steuerCent: Cent;
  verlustvortragNeuCent: Cent;
}
export interface KstErgebnis extends SteuerTeil {
  zvECent: Cent;
  solzCent: Cent;
}
export interface GewstErgebnis extends SteuerTeil {
  gewerbeertragCent: Cent;
  messbetragCent: Cent;
}
export interface SteuerErgebnis {
  steuerlichesErgebnisCent: Cent;
  kst: KstErgebnis;
  gewst: GewstErgebnis;
  summeCent: Cent;
}

const EINE_MILLION_CENT = 100_000_000;

/** Verlustabzug nach § 10d EStG bzw. § 10a GewStG: bis 1 Mio. € voll, darüber `prozent` des Mehrbetrags. */
export function verlustabzug(ergebnisCent: Cent, vortragCent: Cent, prozent = 60): { abzugCent: Cent; vortragNeuCent: Cent } {
  if (ergebnisCent <= 0) return { abzugCent: 0, vortragNeuCent: vortragCent - ergebnisCent };
  const sockel = Math.min(ergebnisCent, EINE_MILLION_CENT);
  const hoechstbetrag = sockel + Math.floor(((ergebnisCent - sockel) * prozent) / 100);
  const abzugCent = Math.min(vortragCent, hoechstbetrag);
  return { abzugCent, vortragNeuCent: vortragCent - abzugCent };
}

/** § 10d Abs. 2 EStG (über § 8 Abs. 1 KStG): 70 % für 2024 bis 2027 (Wachstumschancengesetz), sonst 60 %; § 10a GewStG bleibt bei 60 %. */
export function mindestbesteuerungKstProzent(jahr: number): number {
  return jahr >= 2024 && jahr <= 2027 ? 70 : 60;
}

/**
 * Körperschaftsteuer 15 %, Solidaritätszuschlag 5,5 % der KSt, Gewerbesteuer 3,5 % × Hebesatz; kein Freibetrag für Kapitalgesellschaften.
 * Vereinfachung: Der Gewerbeertrag ist das steuerliche Ergebnis ohne Hinzurechnungen und Kürzungen nach §§ 8, 9 GewStG.
 * Die Rückstellung ist eine Schätzung; maßgeblich ist der Steuerbescheid.
 */
export function berechneSteuern(e: SteuerEingabe): SteuerErgebnis {
  const steuerlichesErgebnisCent = e.ergebnisCent + e.nichtAbziehbarCent;

  const k = verlustabzug(steuerlichesErgebnisCent, e.verlustvortragKstCent, mindestbesteuerungKstProzent(e.jahr));
  const zvECent = Math.max(0, Math.floor((steuerlichesErgebnisCent - k.abzugCent) / 100) * 100);
  const kstCent = Math.round((zvECent * 15) / 100);
  const solzCent = Math.round((kstCent * 55) / 1000);

  const g = verlustabzug(steuerlichesErgebnisCent, e.verlustvortragGewstCent);
  const gewerbeertragCent = Math.max(0, Math.floor((steuerlichesErgebnisCent - g.abzugCent) / 10_000) * 10_000);
  const messbetragCent = Math.round((gewerbeertragCent * 35) / 1000);
  const gewstCent = Math.round((messbetragCent * e.hebesatzProzent) / 100);

  return {
    steuerlichesErgebnisCent,
    kst: { verlustabzugCent: k.abzugCent, zvECent, steuerCent: kstCent, solzCent, verlustvortragNeuCent: k.vortragNeuCent },
    gewst: { verlustabzugCent: g.abzugCent, gewerbeertragCent, messbetragCent, steuerCent: gewstCent, verlustvortragNeuCent: g.vortragNeuCent },
    summeCent: kstCent + solzCent + gewstCent,
  };
}
