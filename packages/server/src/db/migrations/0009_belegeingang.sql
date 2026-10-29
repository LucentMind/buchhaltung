-- Belegeingang: wartende Belege (die Datei liegt schon in belege/) und Läufe des Auslesens mit Claude.
CREATE TABLE beleg_eingang (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sha256 TEXT NOT NULL UNIQUE,
  dateiname TEXT NOT NULL,
  mime TEXT NOT NULL CHECK (mime IN ('application/pdf', 'image/png', 'image/jpeg')),
  groesse_bytes INTEGER NOT NULL,
  quelle TEXT NOT NULL CHECK (quelle IN ('ablage', 'ordner')),
  status TEXT NOT NULL CHECK (status IN ('erkannt', 'nicht_erkannt', 'wird_gelesen', 'fehler')),
  hinweis TEXT,
  datum TEXT,
  betrag_cent INTEGER CHECK (betrag_cent IS NULL OR betrag_cent > 0),
  steuer_cent INTEGER,
  aussteller TEXT,
  rechnungsnummer TEXT,
  erkannt_durch TEXT CHECK (erkannt_durch IS NULL OR erkannt_durch IN ('text', 'claude', 'hand')),
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Bleibt nach dem Zuordnen erhalten; Grundlage des Monatsdeckels.
CREATE TABLE belegeingang_lauf (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  zeitpunkt TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  modell TEXT NOT NULL,
  kosten_usd REAL NOT NULL DEFAULT 0,
  ergebnis TEXT NOT NULL CHECK (ergebnis IN ('erkannt', 'nicht_erkannt', 'fehler'))
);
CREATE INDEX idx_belegeingang_lauf_zeitpunkt ON belegeingang_lauf (zeitpunkt);

INSERT OR IGNORE INTO einstellung (schluessel, wert) VALUES ('belegeingang_claude', 'manuell');
INSERT OR IGNORE INTO einstellung (schluessel, wert) VALUES ('belegeingang_deckel_usd', '2');
INSERT OR IGNORE INTO einstellung (schluessel, wert) VALUES ('belegeingang_modell', 'claude-sonnet-5-5');
