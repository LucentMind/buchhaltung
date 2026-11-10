-- Projekte: interne Kostenrechnung neben der Buchhaltung. Die Zuordnung ändert keine Buchung.
CREATE TABLE projekt (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  kuerzel TEXT NOT NULL UNIQUE CHECK (length(kuerzel) BETWEEN 1 AND 6),
  ton INTEGER NOT NULL DEFAULT 1 CHECK (ton BETWEEN 1 AND 4),
  beschreibung TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'aktiv' CHECK (status IN ('aktiv', 'ruhend', 'beendet')),
  start_datum TEXT NOT NULL,
  ende_datum TEXT,
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (ende_datum IS NULL OR ende_datum >= start_datum)
);

CREATE TABLE buchung_projekt (
  buchung_id INTEGER PRIMARY KEY REFERENCES buchung(id) ON DELETE CASCADE,
  projekt_id INTEGER NOT NULL REFERENCES projekt(id)
);
CREATE INDEX idx_buchung_projekt_projekt ON buchung_projekt(projekt_id);

-- Bewusst ohne Fremdschlüssel auf buchung: bleibt nach dem Löschen lesbar.
CREATE TABLE projekt_verlauf (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  zeitpunkt TEXT NOT NULL,
  buchung_id INTEGER NOT NULL,
  projekt_alt_id INTEGER,
  projekt_neu_id INTEGER,
  quelle TEXT NOT NULL CHECK (quelle IN ('erfassung', 'umhaengen', 'sammel', 'storno', 'rechnung', 'vorlage', 'bankimport', 'anlage', 'agent'))
);
CREATE INDEX idx_projekt_verlauf_buchung ON projekt_verlauf(buchung_id);

CREATE TABLE konto_kategorie (
  konto_id INTEGER PRIMARY KEY REFERENCES konto(id) ON DELETE CASCADE,
  kategorie TEXT NOT NULL
);

-- Bezug AfA-Buchung → Anlage; der Abschlussschritt afa schreibt ihn ab jetzt mit.
CREATE TABLE anlage_afa_buchung (
  buchung_id INTEGER PRIMARY KEY REFERENCES buchung(id) ON DELETE CASCADE,
  anlage_id INTEGER NOT NULL REFERENCES anlage(id) ON DELETE CASCADE
);
CREATE INDEX idx_anlage_afa_buchung_anlage ON anlage_afa_buchung(anlage_id);

ALTER TABLE kunde ADD COLUMN standard_projekt_id INTEGER REFERENCES projekt(id);
ALTER TABLE rechnung ADD COLUMN projekt_id INTEGER REFERENCES projekt(id);
ALTER TABLE vorlage ADD COLUMN projekt_id INTEGER REFERENCES projekt(id);
ALTER TABLE anlage ADD COLUMN projekt_id INTEGER REFERENCES projekt(id);
