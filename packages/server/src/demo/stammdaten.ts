import type { Stammdaten } from '@buchhaltung/shared';

/** Erfundene Stammdaten für Tests und den Demo-Datensatz. */
export const MUSTER_STAMMDATEN: Stammdaten = {
  firma: 'Muster GmbH', rechtsform: 'GmbH', strasse: 'Musterstraße', hausnummer: '1a', plz: '80331', ort: 'München',
  registergericht: 'Amtsgericht München', handelsregisternummer: 'HRB 123456', bundesland: 'BY', steuernummer: '181/815/08155', finanzamt: 'München',
  ustId: '', wirtschaftsId: '', geschaeftsfuehrer: 'Erika Mustermann', gesellschafter: 'Erika Mustermann (100 %)',
  steuerlicheBeratung: false, versteuerung: 'ist',
  angabenUnterBilanz: 'Haftungsverhältnisse, Vorschüsse und Kredite an Mitglieder der Geschäftsführung sowie eigene Anteile bestehen nicht.',
};
