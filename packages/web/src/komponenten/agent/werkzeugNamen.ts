/** Titel der Freigabekarten, zugleich Anzeigename der schreibenden Tools. */
export const SCHREIB_TITEL: Record<string, string> = {
  buchung_erstellen: 'Buchung anlegen', buchung_aendern: 'Buchung ändern', buchung_stornieren: 'Buchung stornieren', buchung_loeschen: 'Buchung löschen',
  beleg_anhaengen: 'Beleg anhängen', beleg_entfernen: 'Beleg entfernen', konto_anlegen: 'Konto anlegen', konto_aendern: 'Konto ändern',
  vorlage_anlegen: 'Vorlage anlegen', vorlage_aendern: 'Vorlage ändern', vorlage_loeschen: 'Vorlage löschen', anlage_anlegen: 'Anlage erfassen', anlage_aendern: 'Anlage ändern',
  anlage_loeschen: 'Anlage löschen', klaerung_erledigen: 'Klärung erledigen', abschluss_schritt_erzeugen: 'Abschlussschritt erzeugen', rueckstellung_setzen: 'Rückstellung setzen',
  jahr_abschliessen: 'Jahr abschließen', frist_erledigt: 'Frist erledigen', einstellungen_schreiben: 'Steuerparameter ändern', stammdaten_schreiben: 'Stammdaten ändern',
  rechnung_entwurf_anlegen: 'Rechnungsentwurf anlegen', rechnung_entwurf_aendern: 'Rechnungsentwurf ändern', kunde_anlegen: 'Kunde anlegen',
};

const LESE_NAMEN: Record<string, string> = {
  geschaeftsjahre: 'Geschäftsjahre', konten_liste: 'Kontenplan', saldenliste: 'Saldenliste', kontenblatt: 'Kontenblatt', buchungen_suchen: 'Buchungssuche',
  buchung_lesen: 'Buchung', belegnummer_vorschlag: 'Belegnummer', buchung_vorschau: 'Buchungsvorschau', dashboard: 'Übersicht', pruefungen: 'Prüfungen',
  abschluss_status: 'Abschlussstatus', auswertung: 'Auswertung', vorlagen_liste: 'Vorlagen', anlagen_liste: 'Anlagen', afa_plan: 'AfA-Plan', klaerung_liste: 'Klärungen',
  fristen: 'Fristen', ustva: 'Voranmeldung', protokoll: 'Protokoll', einstellungen_lesen: 'Steuerparameter', stammdaten_lesen: 'Stammdaten', anhaenge_liste: 'Anhänge',
  rechnungen_liste: 'Rechnungen', rechnung_lesen: 'Rechnung', offene_posten: 'Offene Posten', kunden_liste: 'Kunden', artikel_liste: 'Artikel',
  Read: 'Datei lesen', AskUserQuestion: 'Rückfrage',
};

/** Anzeigename eines Tools; unbekannte Namen (auch mit `mcp__…__`-Präfix) erscheinen ohne Präfix. */
export function werkzeugName(tool: string): string {
  const kurz = tool.replace(/^mcp__[^_]+__/, '');
  return LESE_NAMEN[kurz] ?? SCHREIB_TITEL[kurz] ?? kurz;
}
