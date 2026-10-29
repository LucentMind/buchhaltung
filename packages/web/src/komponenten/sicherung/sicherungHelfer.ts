import { bestaetigungFuer, type JahrKennzahl, type SicherungAnlass, type StandKennzahlen } from '@buchhaltung/shared';

export const ANLASS_TEXT: Record<SicherungAnlass, string> = {
  manuell: 'von Hand',
  herunterfahren: 'beim Beenden',
  jahresabschluss: 'nach Jahresabschluss',
  excel_import: 'nach Excel-Import',
  bankimport: 'nach Bank-Import',
  vor_wiederherstellung: 'vor Wiederherstellung',
  vor_import_ersetzen: 'vor Import mit Ersetzen',
  rechnung: 'nach Rechnung festgeschrieben',
};

const ZEIT = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const TAG = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });

/** Zeitpunkt als „TT.MM.JJJJ, HH:MM“ in Europe/Berlin. */
export const zeitpunktDe = (iso: string): string => ZEIT.format(new Date(iso));
/** Kalendertag eines Zeitpunkts als TT.MM.JJJJ in Europe/Berlin. */
export const tagDe = (iso: string): string => TAG.format(new Date(iso));

export const groesse = (bytes: number): string =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

export const bestaetigungPasst = (eingabe: string, erstelltDatum: string): boolean => eingabe.trim() === bestaetigungFuer(erstelltDatum);

export interface JahrVergleich {
  jahr: number;
  archiv: { status: string; buchungen: number } | null;
  aktuell: { status: string; buchungen: number } | null;
}

/** Jahre beider Stände nebeneinander; ein Jahr, das nur auf einer Seite vorkommt, ist auf der anderen null. */
export function jahresVergleich(archiv: StandKennzahlen, aktuell: StandKennzahlen): JahrVergleich[] {
  const jahre = [...new Set([...archiv.jahre, ...aktuell.jahre].map((j) => j.jahr))].sort((a, b) => a - b);
  const finde = (s: StandKennzahlen, jahr: number) => {
    const j = s.jahre.find((x) => x.jahr === jahr);
    return j ? { status: j.status, buchungen: j.buchungen } : null;
  };
  return jahre.map((jahr) => ({ jahr, archiv: finde(archiv, jahr), aktuell: finde(aktuell, jahr) }));
}

/** Jahresspanne und Buchungssumme, z. B. „2017–2026 · 312 Buchungen“ oder „2026 · 1 Buchung“. */
export function jahreKurz(jahre: JahrKennzahl[]): string {
  if (jahre.length === 0) return '–';
  const zahlen = jahre.map((j) => j.jahr);
  const von = Math.min(...zahlen);
  const bis = Math.max(...zahlen);
  const n = jahre.reduce((s, j) => s + j.buchungen, 0);
  return `${von === bis ? von : `${von}–${bis}`} · ${n} ${n === 1 ? 'Buchung' : 'Buchungen'}`;
}
