import {
  USTVA_ART_NAMEN, formatEuro, svzVorschlag, svzWirksam, ustvaAbweichungen, ustvaKennzahlen, ustvaZeitraeume, ustvaZeitraumVorschlag, zeitraumKurz,
  type Cent, type UstvaAbgleich, type UstvaEinstellung, type UstvaJahresuebersicht, type VorauszahlungHerkunft,
} from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { habenBewegung, ustUebersicht, ustWerte } from './auswertungen';
import { saldoBis } from './salden';
import { leseUstvaEinstellung, letzteAbgaben, zeitraumZeilen } from './ustva';

export interface Vorauszahlungssoll extends VorauszahlungHerkunft { cent: Cent; quelle: 'ustva' | 'konten' }

const gezahlt = (db: Db, jahr: number): Cent => -(habenBewegung(db, '1780', jahr) + habenBewegung(db, '1781', jahr));
const jahrExistiert = (db: Db, jahr: number): boolean => db.prepare('SELECT 1 FROM geschaeftsjahr WHERE jahr = ?').get(jahr) !== undefined;

/** Vorauszahlungssoll der Jahreserklärung: Summe Kz 83 plus Sondervorauszahlung, wenn jeder Zeitraum übermittelt ist; sonst die Konten 1780/1781. */
export function vorauszahlungssoll(db: Db, jahr: number): Vorauszahlungssoll {
  const ausKonten = (warnung: string | null): Vorauszahlungssoll => ({
    cent: gezahlt(db, jahr), quelle: 'konten', warnung,
    herleitung: 'Soll-Bewegung auf 1780 und 1781 (Vorauszahlungen und Sondervorauszahlung, ohne USt-Verrechnung des Abschlusses)',
  });
  const e = leseUstvaEinstellung(db, jahr);
  if (!e || e.zeitraum === 'keine') return ausKonten(null);
  const letzte = letzteAbgaben(db, jahr);
  const fehlend = ustvaZeitraeume(e.zeitraum).filter((z) => !letzte.has(z));
  if (fehlend.length > 0) {
    return ausKonten(`Voranmeldungen ${fehlend.map((z) => zeitraumKurz(jahr, z)).join(', ')} nicht als übermittelt markiert; Vorauszahlungen aus den Konten 1780/1781`);
  }
  const summe = [...letzte.values()].reduce((s, a) => s + a.kz83Cent, 0);
  const svz = svzWirksam(e);
  return {
    cent: summe + svz, quelle: 'ustva', warnung: null,
    herleitung: `Summe Kz 83 der übermittelten Voranmeldungen ${formatEuro(summe)}${svz ? ` plus Sondervorauszahlung ${formatEuro(svz)}` : ''}`,
  };
}

/** Umsatzsteuer minus Vorsteuer des Vorjahres (vor Vorauszahlungen); null ohne Vorjahr. */
export function vorjahresSteuer(db: Db, jahr: number): Cent | null {
  if (!jahrExistiert(db, jahr - 1)) return null;
  const u = ustUebersicht(db, jahr - 1);
  return u.umsatzsteuerCent - u.vorsteuerCent;
}

function abgleich(db: Db, jahr: number, e: UstvaEinstellung & { zeitraum: 'monat' | 'quartal' }): UstvaAbgleich {
  const letzte = letzteAbgaben(db, jahr);
  const fehlend = ustvaZeitraeume(e.zeitraum).filter((z) => !letzte.has(z));
  let kennzahlen: UstvaAbgleich['kennzahlen'] = [];
  if (fehlend.length === 0) {
    const summe: Record<string, Cent> = {};
    for (const a of letzte.values()) for (const [kz, c] of Object.entries(a.kennzahlen)) summe[kz] = (summe[kz] ?? 0) + c;
    const jahrKz = ustvaKennzahlen(jahr, ustWerte(db, `${jahr}-01-01`, `${jahr}-12-31`), svzWirksam(e));
    kennzahlen = ustvaAbweichungen(jahr, summe, jahrKz).map((a) => ({ kennzahl: a.kennzahl, bezeichnung: a.bezeichnung, uebermitteltCent: a.uebermitteltCent, jahrCent: a.aktuellCent }));
  }
  const soll = vorauszahlungssoll(db, jahr);
  const bezahlt = gezahlt(db, jahr);
  return {
    fehlend, kennzahlen, vorauszahlungssollCent: soll.cent, vorauszahlungssollQuelle: soll.quelle, gezahltCent: bezahlt, offenCent: soll.cent - bezahlt,
    altbestand1790Cent: saldoBis(db, '1790', `${jahr}-12-31`, { ohneSchrittImJahr: { schritt: 'ust', jahr } }),
  };
}

export function ustvaJahresuebersicht(db: Db, jahr: number, heute: string): UstvaJahresuebersicht {
  const einstellung = leseUstvaEinstellung(db, jahr);
  const steuer = vorjahresSteuer(db, jahr);
  const vorschlag = ustvaZeitraumVorschlag(jahr, steuer);
  const vorjahr = leseUstvaEinstellung(db, jahr - 1);
  const vorgabe: UstvaEinstellung = einstellung ?? (vorjahr ? { ...vorjahr, svzCent: null } : { zeitraum: vorschlag.art, dauerfrist: false, svzCent: null });
  const svzVorschlagCent = vorgabe.zeitraum === 'monat' && vorgabe.dauerfrist && jahrExistiert(db, jahr - 1) ? svzVorschlag(vorauszahlungssoll(db, jahr - 1).cent) : null;
  const warnungen: string[] = [];
  if (einstellung && steuer !== null && einstellung.zeitraum !== vorschlag.art) {
    warnungen.push(`Nach der Vorjahressteuer wäre „${USTVA_ART_NAMEN[vorschlag.art]}“ zu erwarten. ${vorschlag.begruendung} Das Finanzamt legt fest; bei abweichender Mitteilung ignorieren.`);
  }
  const aktiv = einstellung && einstellung.zeitraum !== 'keine' ? { ...einstellung, zeitraum: einstellung.zeitraum } : null;
  return { jahr, einstellung, vorgabe, vorschlag, vorjahresSteuerCent: steuer, svzVorschlagCent, zeitraeume: zeitraumZeilen(db, jahr, heute), abgleich: aktiv ? abgleich(db, jahr, aktiv) : null, warnungen };
}
