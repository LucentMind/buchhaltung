CREATE TABLE anlage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bezeichnung TEXT NOT NULL,
  konto_id INTEGER NOT NULL REFERENCES konto(id),
  afa_konto_id INTEGER NOT NULL REFERENCES konto(id),
  anschaffung_datum TEXT NOT NULL,
  anschaffung_cent INTEGER NOT NULL CHECK (anschaffung_cent >= 0),
  nutzungsdauer_monate INTEGER NOT NULL CHECK (nutzungsdauer_monate > 0),
  methode TEXT NOT NULL CHECK (methode IN ('linear', 'gwg_sofort')),
  restwert_cent INTEGER NOT NULL DEFAULT 0 CHECK (restwert_cent >= 0),
  abgang_datum TEXT,
  anschaffungs_buchung_id INTEGER REFERENCES buchung(id) ON DELETE SET NULL,
  buchwert_start_cent INTEGER,
  buchwert_start_jahr INTEGER,
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((buchwert_start_cent IS NULL) = (buchwert_start_jahr IS NULL))
);

CREATE TABLE vorlage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  text_muster TEXT NOT NULL DEFAULT '',
  gegenkonto_id INTEGER NOT NULL REFERENCES konto(id),
  finanzkonto_id INTEGER NOT NULL REFERENCES konto(id),
  richtung TEXT NOT NULL CHECK (richtung IN ('ausgabe', 'einnahme')),
  steuerschluessel_id INTEGER REFERENCES steuerschluessel(id),
  import_regex TEXT,
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE bankimport_profil (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  finanzkonto_id INTEGER NOT NULL REFERENCES konto(id),
  trennzeichen TEXT NOT NULL,
  kodierung TEXT NOT NULL CHECK (kodierung IN ('utf-8', 'windows-1252')),
  kopfzeilen_ueberspringen INTEGER NOT NULL DEFAULT 0,
  spalte_datum TEXT NOT NULL,
  spalte_betrag TEXT NOT NULL,
  spalte_text TEXT NOT NULL,
  spalte_empfaenger TEXT,
  spalte_saldo TEXT,
  datumsformat TEXT NOT NULL CHECK (datumsformat IN ('TT.MM.JJJJ', 'JJJJ-MM-TT')),
  dezimaltrenner TEXT NOT NULL CHECK (dezimaltrenner IN (',', '.')),
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE kontoauszug_saldo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  konto_id INTEGER NOT NULL REFERENCES konto(id),
  datum TEXT NOT NULL,
  saldo_cent INTEGER NOT NULL,
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (konto_id, datum)
);

CREATE TABLE einstellung (
  schluessel TEXT PRIMARY KEY,
  wert TEXT NOT NULL
);
