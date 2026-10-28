/** Titel der Anwendung, solange keine Firma in den Stammdaten steht. */
export const STANDARD_TITEL = 'Buchhaltung';

export function anzeigeFirma(firma: string | null | undefined): string {
  const f = (firma ?? '').trim();
  return f === '' ? STANDARD_TITEL : f;
}
