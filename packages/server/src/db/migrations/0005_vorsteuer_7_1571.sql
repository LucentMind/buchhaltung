-- DATEV-SKR03: 1571 ist „Abziehbare Vorsteuer 7 %“, 1575 „Abziehbare Vorsteuer 16 %“. VST7 bucht künftig auf 1571.
-- Ein bereits bebuchtes 1575 bleibt unverändert; die Auswertungen zählen es weiter zur Vorsteuer.
INSERT OR IGNORE INTO konto (nummer, name, typ, taxonomie_position)
  VALUES ('1571', 'Abziehbare Vorsteuer 7 %', 'steuer', 'bs.ass.currAss.receiv.other.vat');
UPDATE steuerschluessel SET steuerkonto_id = (SELECT id FROM konto WHERE nummer = '1571') WHERE code = 'VST7';
UPDATE konto
   SET name = 'Abziehbare Vorsteuer 16 %', aktiv = 0, geaendert_am = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE nummer = '1575'
   AND NOT EXISTS (SELECT 1 FROM buchungszeile z WHERE z.konto_id = konto.id);
