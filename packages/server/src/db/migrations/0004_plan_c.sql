CREATE TABLE stammdaten (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  firma TEXT NOT NULL DEFAULT '',
  rechtsform TEXT NOT NULL DEFAULT 'GmbH' CHECK (rechtsform = 'GmbH'),
  strasse TEXT NOT NULL DEFAULT '',
  hausnummer TEXT NOT NULL DEFAULT '',
  plz TEXT NOT NULL DEFAULT '',
  ort TEXT NOT NULL DEFAULT '',
  registergericht TEXT NOT NULL DEFAULT '',
  handelsregisternummer TEXT NOT NULL DEFAULT '',
  steuernummer TEXT NOT NULL DEFAULT '',
  finanzamt TEXT NOT NULL DEFAULT '',
  ust_id TEXT NOT NULL DEFAULT '',
  wirtschafts_id TEXT NOT NULL DEFAULT '',
  geschaeftsfuehrer TEXT NOT NULL DEFAULT '',
  gesellschafter TEXT NOT NULL DEFAULT '',
  steuerliche_beratung INTEGER NOT NULL DEFAULT 0 CHECK (steuerliche_beratung IN (0, 1)),
  angaben_unter_bilanz TEXT NOT NULL DEFAULT '',
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO stammdaten (id, angaben_unter_bilanz)
VALUES (1, 'Haftungsverhältnisse, Vorschüsse und Kredite an Mitglieder der Geschäftsführung sowie eigene Anteile bestehen nicht.');

CREATE TABLE beleg (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  buchung_id INTEGER NOT NULL REFERENCES buchung(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  dateiname_original TEXT NOT NULL,
  mime TEXT NOT NULL CHECK (mime IN ('application/pdf', 'image/png', 'image/jpeg')),
  groesse_bytes INTEGER NOT NULL CHECK (groesse_bytes > 0),
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (buchung_id, sha256)
);
CREATE INDEX idx_beleg_sha ON beleg(sha256);

CREATE TABLE frist_status (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jahr INTEGER NOT NULL,
  art TEXT NOT NULL CHECK (art IN ('ust', 'kst', 'gewst', 'ebilanz', 'offenlegung')),
  erledigt_am TEXT,
  notiz TEXT NOT NULL DEFAULT '',
  UNIQUE (jahr, art)
);

UPDATE geschaeftsjahr SET taxonomie_version = CASE WHEN jahr >= 2025 THEN '6.9' ELSE '6.8' END;
