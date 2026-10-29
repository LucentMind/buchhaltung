import type { UstvaZeitraum, UstvaZeitraumArt } from './ustva/typen';
import { ustvaZeitraeume, zeitraumGrenzen } from './ustva/zeitraum';

export const FRIST_ARTEN = ['ust', 'kst', 'gewst', 'ebilanz', 'offenlegung'] as const;
export type FristArt = (typeof FRIST_ARTEN)[number];

export const FRIST_NAMEN: Record<FristArt, string> = {
  ust: 'Umsatzsteuererklärung',
  kst: 'Körperschaftsteuererklärung',
  gewst: 'Gewerbesteuererklärung',
  ebilanz: 'E-Bilanz',
  offenlegung: 'Offenlegung (Unternehmensregister)',
};

/** Verlängerte Abgabefristen nach Art. 97 § 36 Abs. 3 EGAO (ohne / mit Beratung), vor der Wochenendregel. */
const AUSNAHMEN: Record<number, { ohne: string; mit: string }> = {
  2022: { ohne: '2023-10-02', mit: '2024-07-31' },
  2023: { ohne: '2024-08-31', mit: '2025-05-31' },
  2024: { ohne: '2025-07-31', mit: '2026-04-30' },
};

/** Fällt das Datum auf Samstag oder Sonntag, gilt der folgende Montag (§ 108 Abs. 3 AO; Feiertage unberücksichtigt). */
export function naechsterWerktag(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const tag = d.getUTCDay();
  if (tag === 6) d.setUTCDate(d.getUTCDate() + 2);
  if (tag === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function letzterFebruar(jahr: number): string {
  const schalt = (jahr % 4 === 0 && jahr % 100 !== 0) || jahr % 400 === 0;
  return `${jahr}-02-${schalt ? '29' : '28'}`;
}

/** Gesetzliche Fristen für das Wirtschaftsjahr `jahr` (Kalenderjahr). */
export function fristen(jahr: number, beratung: boolean): { art: FristArt; datum: string }[] {
  const ausnahme = AUSNAHMEN[jahr];
  const steuer = naechsterWerktag(ausnahme ? (beratung ? ausnahme.mit : ausnahme.ohne) : beratung ? letzterFebruar(jahr + 2) : `${jahr + 1}-07-31`);
  return [
    { art: 'ust', datum: steuer },
    { art: 'kst', datum: steuer },
    { art: 'gewst', datum: steuer },
    { art: 'ebilanz', datum: steuer },
    { art: 'offenlegung', datum: `${jahr + 1}-12-31` },
  ];
}

/** Fristen der Voranmeldung; erledigt ergibt sich aus der Übermittlung, nicht aus frist_status. */
export type UstvaFristArt = 'ustva' | 'ustva_svz';

/** 10. Tag des Monats, der `abstand` Monate nach dem Monat `monat` (1–12) des Jahres liegt. */
function zehnterNach(jahr: number, monat: number, abstand: number): string {
  const index = jahr * 12 + (monat - 1) + abstand;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-10`;
}

/** Abgabefrist je Zeitraum: 10. nach Ablauf (§ 18 Abs. 1 UStG), mit Dauerfristverlängerung einen Monat später (§ 46 UStDV). */
export function ustvaFristen(jahr: number, art: UstvaZeitraumArt, dauerfrist: boolean): { zeitraum: UstvaZeitraum; datum: string }[] {
  return ustvaZeitraeume(art).map((zeitraum) => {
    const letzterMonat = Number(zeitraumGrenzen(jahr, zeitraum).bis.slice(5, 7));
    return { zeitraum, datum: naechsterWerktag(zehnterNach(jahr, letzterMonat, dauerfrist ? 2 : 1)) };
  });
}

/** Anmeldung und Zahlung der Sondervorauszahlung mit dem Antrag auf Dauerfristverlängerung (§ 48 UStDV). */
export const svzFrist = (jahr: number): string => naechsterWerktag(`${jahr}-02-10`);
