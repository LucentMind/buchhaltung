import type { Cent } from '../geld';
import type { EinheitCode } from './einheiten';

export const RECHNUNG_SAETZE = [19, 7, 0] as const;
export type RechnungSatz = (typeof RECHNUNG_SAETZE)[number];
export type Preisart = 'netto' | 'brutto';

export interface PositionEingabe {
  artikelId: number | null;
  text: string;
  mengeMilli: number;
  einheit: EinheitCode;
  /** In der Preisart der Rechnung. */
  preisCent: Cent;
  steuersatz: RechnungSatz;
  befreiungsgrund: string;
  erloeskonto: string;
}

export interface PositionBerechnet extends PositionEingabe {
  pos: number;
  nettoPreisCent: Cent;
  nettoCent: Cent;
  /** Nur bei Bruttopreisen: Menge × eingegebener Bruttopreis. */
  bruttoEingabeCent: Cent | null;
}

export interface SteuerZeile {
  satz: RechnungSatz;
  nettoCent: Cent;
  steuerCent: Cent;
  befreiungsgrund: string;
}

export interface RechnungSummen {
  positionen: PositionBerechnet[];
  steuer: SteuerZeile[];
  nettoCent: Cent;
  steuerCent: Cent;
  bruttoCent: Cent;
  /** Summe der eingegebenen Bruttobeträge minus berechnetes Brutto; 0 bei Nettopreisen. */
  rundungsdifferenzCent: Cent;
}

export interface AnteilJeSatz {
  satz: RechnungSatz;
  nettoCent: Cent;
  steuerCent: Cent;
}

/** Kaufmännisch runden, symmetrisch um null. */
export const rundeCent = (x: number): Cent => (x < 0 ? -Math.round(-x) : Math.round(x)) || 0;

export const zeilenBetrag = (mengeMilli: number, preisCent: Cent): Cent => rundeCent((mengeMilli * preisCent) / 1000);

export const nettoAusBrutto = (bruttoCent: Cent, satz: RechnungSatz): Cent => (satz === 0 ? bruttoCent : rundeCent((bruttoCent * 100) / (100 + satz)));

const summe = (werte: Cent[]): Cent => werte.reduce((a, b) => a + b, 0);

/** EN 16931: Positionsnetto je Zeile gerundet, Steuer je Satz auf die Nettosumme. */
export function berechneRechnung(positionen: PositionEingabe[], preisart: Preisart): RechnungSummen {
  const berechnet: PositionBerechnet[] = positionen.map((p, i) => {
    const nettoPreisCent = preisart === 'brutto' ? nettoAusBrutto(p.preisCent, p.steuersatz) : p.preisCent;
    return {
      ...p,
      pos: i + 1,
      nettoPreisCent,
      nettoCent: zeilenBetrag(p.mengeMilli, nettoPreisCent),
      bruttoEingabeCent: preisart === 'brutto' ? zeilenBetrag(p.mengeMilli, p.preisCent) : null,
    };
  });
  const steuer: SteuerZeile[] = RECHNUNG_SAETZE.flatMap((satz) => {
    const ps = berechnet.filter((p) => p.steuersatz === satz);
    if (ps.length === 0) return [];
    const nettoCent = summe(ps.map((p) => p.nettoCent));
    return [{ satz, nettoCent, steuerCent: rundeCent((nettoCent * satz) / 100), befreiungsgrund: satz === 0 ? ps[0]!.befreiungsgrund : '' }];
  });
  const nettoCent = summe(steuer.map((s) => s.nettoCent));
  const steuerCent = summe(steuer.map((s) => s.steuerCent));
  const bruttoCent = nettoCent + steuerCent;
  const rundungsdifferenzCent = preisart === 'brutto' ? summe(berechnet.map((p) => p.bruttoEingabeCent!)) - bruttoCent : 0;
  return { positionen: berechnet, steuer, nettoCent, steuerCent, bruttoCent, rundungsdifferenzCent };
}

export const anteileAus = (steuer: SteuerZeile[]): AnteilJeSatz[] => steuer.map((s) => ({ satz: s.satz, nettoCent: s.nettoCent, steuerCent: s.steuerCent }));

export const summeAnteile = (a: AnteilJeSatz[]): Cent => summe(a.map((x) => x.nettoCent + x.steuerCent));

export function minusAnteile(a: AnteilJeSatz[], b: AnteilJeSatz[]): AnteilJeSatz[] {
  return a.map((x) => {
    const y = b.find((z) => z.satz === x.satz);
    return { satz: x.satz, nettoCent: x.nettoCent - (y?.nettoCent ?? 0), steuerCent: x.steuerCent - (y?.steuerCent ?? 0) };
  });
}

/**
 * Teilt einen Zahlbetrag im Verhältnis der Bruttobeträge je Satz auf Netto und Steuer auf.
 * Schließt der Betrag die Rechnung genau, kommen exakt die offenen Anteile zurück.
 */
export function verteileZahlung(steuer: SteuerZeile[], offen: AnteilJeSatz[], betragCent: Cent): AnteilJeSatz[] {
  if (betragCent === summeAnteile(offen)) return offen.map((a) => ({ ...a }));
  const brutto = steuer.map((s) => s.nettoCent + s.steuerCent);
  const gesamt = summe(brutto);
  let rest = betragCent;
  return steuer.map((s, i) => {
    const anteilBrutto = i === steuer.length - 1 ? rest : rundeCent((betragCent * brutto[i]!) / gesamt);
    rest -= anteilBrutto;
    const steuerCent = brutto[i] === 0 ? 0 : rundeCent((anteilBrutto * s.steuerCent) / brutto[i]!);
    return { satz: s.satz, nettoCent: anteilBrutto - steuerCent, steuerCent };
  });
}
