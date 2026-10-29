-- Voranmeldungszeitraum je Geschäftsjahr; fehlt die Zeile, ist das Jahr nicht eingerichtet.
CREATE TABLE ustva_jahr (
  jahr INTEGER PRIMARY KEY,
  zeitraum TEXT NOT NULL CHECK (zeitraum IN ('monat', 'quartal', 'keine')),
  dauerfrist INTEGER NOT NULL DEFAULT 0 CHECK (dauerfrist IN (0, 1)),
  svz_cent INTEGER CHECK (svz_cent IS NULL OR svz_cent >= 0),
  geaendert_am TEXT NOT NULL
);

-- Übermittelte Voranmeldungen mit Schnappschuss der Kennzahlen; Version 2 und höher sind Berichtigungen.
CREATE TABLE ustva_abgabe (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jahr INTEGER NOT NULL,
  zeitraum TEXT NOT NULL CHECK (zeitraum IN ('01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '41', '42', '43', '44')),
  version INTEGER NOT NULL CHECK (version >= 1),
  uebermittelt_am TEXT NOT NULL,
  kennzahlen_json TEXT NOT NULL,
  kz83_cent INTEGER NOT NULL,
  notiz TEXT NOT NULL DEFAULT '',
  erstellt_am TEXT NOT NULL,
  UNIQUE (jahr, zeitraum, version)
);
