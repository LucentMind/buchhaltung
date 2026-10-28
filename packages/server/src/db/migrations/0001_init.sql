CREATE TABLE geschaeftsjahr (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jahr INTEGER NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'offen'
    CHECK (status IN ('offen', 'abgeschlossen', 'geaendert_nach_abschluss')),
  abgeschlossen_am TEXT,
  ebilanz_exportiert_am TEXT,
  taxonomie_version TEXT NOT NULL DEFAULT '6.8',
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE konto (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nummer TEXT NOT NULL UNIQUE CHECK (length(nummer) = 4),
  name TEXT NOT NULL,
  typ TEXT NOT NULL
    CHECK (typ IN ('aktiv', 'passiv', 'aufwand', 'ertrag', 'steuer', 'eigenkapital_ergebnis')),
  taxonomie_position TEXT,
  aktiv INTEGER NOT NULL DEFAULT 1 CHECK (aktiv IN (0, 1)),
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE steuerschluessel (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  bezeichnung TEXT NOT NULL,
  satz_prozent REAL NOT NULL,
  steuerkonto_id INTEGER REFERENCES konto(id)
);

CREATE TABLE buchung (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  geschaeftsjahr_id INTEGER NOT NULL REFERENCES geschaeftsjahr(id),
  datum TEXT NOT NULL,
  belegnummer TEXT NOT NULL,
  text TEXT NOT NULL,
  herkunft TEXT NOT NULL
    CHECK (herkunft IN ('manuell', 'vorlage', 'bankimport', 'abschluss', 'migration')),
  abschluss_schritt TEXT,
  storno_fuer_id INTEGER REFERENCES buchung(id) ON DELETE SET NULL,
  notiz TEXT,
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (geschaeftsjahr_id, belegnummer)
);
CREATE INDEX idx_buchung_datum ON buchung(datum);
CREATE INDEX idx_buchung_jahr ON buchung(geschaeftsjahr_id);

CREATE TABLE buchungszeile (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  buchung_id INTEGER NOT NULL REFERENCES buchung(id) ON DELETE CASCADE,
  konto_id INTEGER NOT NULL REFERENCES konto(id),
  seite TEXT NOT NULL CHECK (seite IN ('soll', 'haben')),
  betrag_cent INTEGER NOT NULL CHECK (betrag_cent > 0),
  steuerschluessel_id INTEGER REFERENCES steuerschluessel(id),
  erzeugt_durch_steuer INTEGER NOT NULL DEFAULT 0 CHECK (erzeugt_durch_steuer IN (0, 1))
);
CREATE INDEX idx_zeile_buchung ON buchungszeile(buchung_id);
CREATE INDEX idx_zeile_konto ON buchungszeile(konto_id);

CREATE TABLE aenderungsprotokoll (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  zeitpunkt TEXT NOT NULL,
  geschaeftsjahr_id INTEGER NOT NULL REFERENCES geschaeftsjahr(id),
  buchung_id INTEGER,
  aktion TEXT NOT NULL
    CHECK (aktion IN ('erstellt', 'geaendert', 'geloescht', 'jahr_entsperrt', 'jahr_abgeschlossen', 'migriert')),
  vorher_json TEXT,
  nachher_json TEXT,
  begruendung TEXT
);
CREATE INDEX idx_protokoll_jahr ON aenderungsprotokoll(geschaeftsjahr_id);

CREATE TABLE klaerung (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quelle TEXT NOT NULL CHECK (quelle IN ('migration', 'bankimport')),
  quelle_referenz TEXT,
  datum TEXT,
  betrag_cent INTEGER,
  text TEXT NOT NULL,
  vorschlag_konto TEXT,
  vorschlag_gegenkonto TEXT,
  vorschlag_steuerschluessel TEXT,
  hinweis TEXT,
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'erledigt')),
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE migration_ebwert (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  abschluss_jahr INTEGER NOT NULL,
  konto_nummer TEXT NOT NULL,
  saldo_cent INTEGER NOT NULL,
  quelle_zeile INTEGER NOT NULL,
  text TEXT
);
