const JE_SEITE: Record<string, string[]> = {
  '/': ['Was steht in diesem Jahr an?', 'Erkläre mir die offenen Prüfungen.', 'Fasse das Geschäftsjahr kurz zusammen.'],
  '/buchen': ['Ich möchte eine Buchung erfassen.', 'Prüfe die letzte Buchung auf Plausibilität.', 'Gibt es Lücken in den Belegnummern?'],
  '/bank-import': ['Welche Einträge der Klärungsliste sind offen?', 'Schlage für die offenen Klärungen Konten vor.', 'Welche Vorlagen passen zu häufigen Bankbuchungen?'],
  '/konten': ['Welches Konto passt für …?', 'Welche inaktiven Konten haben noch einen Saldo?', 'Erkläre mir den Saldo des markierten Kontos.'],
  '/anlagen': ['Zeige den AfA-Plan aller Anlagen.', 'Welche Anlagen sind in diesem Jahr vollständig abgeschrieben?', 'Ich möchte ein Anlagegut erfassen.'],
  '/auswertungen': ['Erkläre mir die Bilanz.', 'Erkläre mir die Umsatzsteuer-Übersicht.', 'Vergleiche die GuV mit dem Vorjahr.'],
  '/abschluss': ['Erkläre mir die offenen Prüfungen.', 'Erkläre die Steuerherleitung dieses Jahres.', 'Was fehlt noch zum Jahresabschluss?'],
  '/exporte': ['Welche Fristen sind in diesem Jahr offen?', 'Ist die E-Bilanz-Zuordnung vollständig?', 'Was muss vor dem Export noch erledigt werden?'],
  '/elster': ['Erkläre mir die Werte für die Umsatzsteuererklärung.', 'Erkläre mir die Werte für die Körperschaftsteuererklärung.', 'Welche Fristen gelten für ELSTER?'],
  '/einstellungen': ['Erkläre mir die Steuerparameter.', 'Welche Vorlagen gibt es?', 'Welche Klärungen sind offen?'],
};
const GENERISCH = ['Was steht in diesem Jahr an?', 'Erkläre mir die offenen Prüfungen.', 'Welche Fristen sind offen?'];

/** Drei Vorschläge für die Route; für unbekannte Routen allgemeine. */
export function schnellaktionenFuer(seite: string): string[] {
  return JE_SEITE[seite] ?? GENERISCH;
}
