-- Bank-Import: Spalten für Sender und Verwendungszweck; Standard-Suchmuster „Bankgebühren“ ohne „entgelt“,
-- weil jede Kartenzahlung „Entgelt Auslandseinsatz“ enthält. Angepasste Suchmuster bleiben unverändert.
ALTER TABLE bankimport_profil ADD COLUMN spalte_sender TEXT;
ALTER TABLE bankimport_profil ADD COLUMN spalte_zweck TEXT;
UPDATE vorlage SET import_regex = 'bankgeb|kontof' WHERE name = 'Bankgebühren' AND import_regex = 'bankgeb|kontof|entgelt';
