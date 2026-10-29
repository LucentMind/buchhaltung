-- Plan D: Altkonto 0867 stammt aus dem Excel-Archiv; neue Verlustvorträge bucht die Ergebnisverwendung auf 0868.
-- Der Import (Herkunft migration) darf es weiterhin bebuchen. Die Erstattungskonten 1540/1549 legt der Seed an.
UPDATE konto SET aktiv = 0 WHERE nummer = '0867';
