/** Kalenderdatum (JJJJ-MM-TT) eines Zeitpunkts in der Zeitzone Europe/Berlin. */
const BERLIN = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });

export function datumBerlin(zeitpunkt: string | number | Date): string {
  return BERLIN.format(new Date(zeitpunkt));
}
