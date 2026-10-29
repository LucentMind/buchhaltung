import { zeitraumKurz, type UstvaStatus, type UstvaZeitraum } from '@buchhaltung/shared';
import type { Ton } from './anzeige';
import type { BuchungVorbelegung } from './buchungHelfer';

export const USTVA_STATUS: Record<UstvaStatus, { text: string; ton: Ton }> = {
  laufend: { text: 'läuft', ton: 'neutral' },
  offen: { text: 'offen', ton: 'warnung' },
  ueberfaellig: { text: 'überfällig', ton: 'fehler' },
  uebermittelt: { text: 'übermittelt', ton: 'ok' },
  abweichend: { text: 'abweichend', ton: 'warnung' },
};

const betragText = (cent: number) => (Math.abs(cent) / 100).toFixed(2).replace('.', ',');

/**
 * „Zahlung buchen“: Zeitraum des laufenden Jahres auf 1780, Vorjahreszeitraum (Dezember/Q4, Berichtigungen) auf 1790.
 * Betrag ist die Zahllast der zuletzt übermittelten Version, ab Version 2 die Differenz zur Vorversion (Berichtigung);
 * ohne Übermittlung das aktuelle Kz 83. Ohne Betrag (0) gibt es keine Vorbelegung.
 */
export function zahlungVorbelegung(jahr: number, zeitraum: UstvaZeitraum, abgaben: { version: number; kz83Cent: number }[], aktuellKz83Cent: number, heute: string): BuchungVorbelegung | null {
  const sortiert = [...abgaben].sort((a, b) => a.version - b.version);
  const letzte = sortiert.at(-1);
  const kz83Cent = letzte ? letzte.kz83Cent - (sortiert.at(-2)?.kz83Cent ?? 0) : aktuellKz83Cent;
  if (kz83Cent === 0) return null;
  const erstattung = kz83Cent < 0;
  const berichtigung = letzte !== undefined && letzte.version > 1;
  return {
    datum: heute,
    text: `${berichtigung ? 'USt-Berichtigung' : erstattung ? 'USt-Erstattung' : 'USt-Vorauszahlung'} ${zeitraumKurz(jahr, zeitraum)}`,
    betrag: betragText(kz83Cent),
    richtung: erstattung ? 'einnahme' : 'ausgabe',
    gegenkonto: Number(heute.slice(0, 4)) === jahr ? '1780' : '1790',
  };
}

export const svzVorbelegung = (jahr: number, svzCent: number, heute: string): BuchungVorbelegung => ({
  datum: heute, text: `USt-Sondervorauszahlung ${jahr}`, betrag: betragText(svzCent), richtung: 'ausgabe', gegenkonto: '1781',
});

/** Erst Überfälliges, Abweichendes oder Offenes, sonst der letzte abgelaufene, sonst der erste Zeitraum. */
export function standardZeitraum(zeilen: { zeitraum: UstvaZeitraum; status: UstvaStatus }[]): UstvaZeitraum | null {
  const dringend = zeilen.find((z) => z.status === 'ueberfaellig' || z.status === 'abweichend' || z.status === 'offen');
  return (dringend ?? [...zeilen].reverse().find((z) => z.status !== 'laufend') ?? zeilen[0])?.zeitraum ?? null;
}
