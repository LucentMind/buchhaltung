import { letzterTagImMonat, toIso } from '../datum';
import { formatEuro, type Cent } from '../geld';
import { USTVA_MONATE, USTVA_QUARTALE, type UstvaEinstellung, type UstvaVorschlag, type UstvaZeitraum, type UstvaZeitraumArt } from './typen';

const MONATSNAMEN = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function ustvaZeitraeume(art: UstvaZeitraumArt): UstvaZeitraum[] {
  if (art === 'monat') return [...USTVA_MONATE];
  if (art === 'quartal') return [...USTVA_QUARTALE];
  return [];
}

export const istQuartal = (z: UstvaZeitraum): boolean => z.startsWith('4');

/** Erster und letzter Monat (1–12) des Zeitraums. */
function monate(z: UstvaZeitraum): [number, number] {
  if (istQuartal(z)) {
    const q = Number(z) - 40;
    return [q * 3 - 2, q * 3];
  }
  return [Number(z), Number(z)];
}

export function zeitraumGrenzen(jahr: number, z: UstvaZeitraum): { von: string; bis: string } {
  const [erster, letzter] = monate(z);
  return { von: toIso(jahr, erster, 1), bis: toIso(jahr, letzter, letzterTagImMonat(jahr, letzter)) };
}

export const zeitraumName = (z: UstvaZeitraum): string => (istQuartal(z) ? `${Number(z) - 40}. Quartal` : MONATSNAMEN[Number(z) - 1]!);
export const zeitraumKurz = (jahr: number, z: UstvaZeitraum): string => (istQuartal(z) ? `Q${Number(z) - 40}/${jahr}` : `${z}/${jahr}`);

/** Grenzen nach § 18 Abs. 2 UStG: bis `keine` ist eine Befreiung möglich, bis `quartal` vierteljährlich, darüber monatlich. */
const SCHWELLEN = [
  { abJahr: 2025, keine: 200_000, quartal: 900_000 },
  { abJahr: 0, keine: 100_000, quartal: 750_000 },
];

export function ustvaZeitraumVorschlag(jahr: number, vorjahresSteuerCent: Cent | null): UstvaVorschlag {
  if (vorjahresSteuerCent === null) return { art: 'quartal', begruendung: 'Kein Vorjahr: das Finanzamt legt den Zeitraum fest.' };
  const s = SCHWELLEN.find((x) => jahr >= x.abJahr)!;
  const steuer = formatEuro(vorjahresSteuerCent);
  if (vorjahresSteuerCent <= s.keine) return { art: 'keine', begruendung: `Vorjahressteuer ${steuer} bis ${formatEuro(s.keine)}: Befreiung möglich (§ 18 Abs. 2 Satz 3 UStG).` };
  if (vorjahresSteuerCent <= s.quartal) return { art: 'quartal', begruendung: `Vorjahressteuer ${steuer} bis ${formatEuro(s.quartal)}: vierteljährlich (§ 18 Abs. 2 Satz 1 UStG).` };
  return { art: 'monat', begruendung: `Vorjahressteuer ${steuer} über ${formatEuro(s.quartal)}: monatlich (§ 18 Abs. 2 Satz 2 UStG).` };
}

/** 1/11 der Vorauszahlungen des Vorjahres einschließlich dessen Sondervorauszahlung (§ 47 UStDV), kaufmännisch auf Cent. */
export const svzVorschlag = (vorjahrSummeCent: Cent): Cent => Math.round(Math.max(0, vorjahrSummeCent) / 11);

/** Sondervorauszahlung, die im Dezember als Kz 39 abgezogen und im Vorauszahlungssoll mitgezählt wird. */
export function svzWirksam(e: UstvaEinstellung | null): Cent {
  return e && e.zeitraum === 'monat' && e.dauerfrist ? (e.svzCent ?? 0) : 0;
}
