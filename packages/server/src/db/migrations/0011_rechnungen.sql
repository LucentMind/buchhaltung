-- Rechnungen und offene Posten (Spec 2026-10-29-rechnungen-design.md).
ALTER TABLE stammdaten ADD COLUMN versteuerung TEXT NOT NULL DEFAULT 'ist' CHECK (versteuerung IN ('ist', 'soll'));

CREATE TABLE rechnung_einstellung (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  iban TEXT NOT NULL DEFAULT '',
  bic TEXT NOT NULL DEFAULT '',
  bank TEXT NOT NULL DEFAULT '',
  kontakt_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  telefon TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  logo BLOB,
  logo_mime TEXT CHECK (logo_mime IS NULL OR logo_mime IN ('image/png', 'image/jpeg')),
  zahlungsziel_tage INTEGER NOT NULL DEFAULT 14 CHECK (zahlungsziel_tage BETWEEN 0 AND 365),
  bagatell_cent INTEGER NOT NULL DEFAULT 500 CHECK (bagatell_cent >= 0),
  mahnfrist_tage INTEGER NOT NULL DEFAULT 10 CHECK (mahnfrist_tage BETWEEN 1 AND 90),
  format_rechnung TEXT NOT NULL DEFAULT 'R-{N:5}',
  format_kunde TEXT NOT NULL DEFAULT 'K-{N:5}',
  text_zahlung TEXT NOT NULL DEFAULT 'Bitte überweisen Sie den Rechnungsbetrag von {betrag} bis zum {faellig_am} unter Angabe der Rechnungsnummer {nummer} auf das unten genannte Konto.',
  text_fuss_unternehmen TEXT NOT NULL DEFAULT '',
  text_fuss_privat TEXT NOT NULL DEFAULT 'Bitte beachten Sie: Sie kommen spätestens 30 Tage nach Fälligkeit und Zugang dieser Rechnung in Verzug, wenn Sie bis dahin nicht zahlen (§ 286 Abs. 3 BGB).',
  text_mahnung_1 TEXT NOT NULL DEFAULT 'sicher haben Sie unsere Rechnung {nummer} vom {datum} übersehen. Bitte überweisen Sie den offenen Betrag von {offen} bis zum {frist}.',
  text_mahnung_2 TEXT NOT NULL DEFAULT 'leider konnten wir zu unserer Rechnung {nummer} vom {datum} bis heute keinen Zahlungseingang feststellen. Bitte überweisen Sie den offenen Betrag von {offen} bis zum {frist}.',
  text_mahnung_3 TEXT NOT NULL DEFAULT 'trotz unserer Erinnerungen ist die Rechnung {nummer} vom {datum} weiterhin offen. Bitte überweisen Sie den offenen Betrag von {offen} spätestens bis zum {frist}. Danach behalten wir uns weitere Schritte vor.',
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO rechnung_einstellung (id) VALUES (1);

-- jahr = 0: Kreis ohne {JJJJ}, zählt über alle Jahre.
CREATE TABLE nummernkreis (
  name TEXT NOT NULL CHECK (name IN ('rechnung', 'kunde')),
  jahr INTEGER NOT NULL,
  letzte INTEGER NOT NULL CHECK (letzte >= 0),
  PRIMARY KEY (name, jahr)
);

CREATE TABLE kunde (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nummer TEXT NOT NULL UNIQUE,
  typ TEXT NOT NULL CHECK (typ IN ('unternehmen', 'privat')),
  name TEXT NOT NULL,
  zusatz TEXT NOT NULL DEFAULT '',
  ansprechpartner TEXT NOT NULL DEFAULT '',
  strasse TEXT NOT NULL DEFAULT '',
  hausnummer TEXT NOT NULL DEFAULT '',
  plz TEXT NOT NULL DEFAULT '',
  ort TEXT NOT NULL DEFAULT '',
  land TEXT NOT NULL DEFAULT 'DE' CHECK (land = 'DE'),
  email TEXT NOT NULL DEFAULT '',
  ust_id TEXT NOT NULL DEFAULT '',
  kaeuferreferenz TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL CHECK (format IN ('zugferd', 'xrechnung', 'pdf')),
  zahlungsziel_tage INTEGER CHECK (zahlungsziel_tage IS NULL OR zahlungsziel_tage BETWEEN 0 AND 365),
  notiz TEXT NOT NULL DEFAULT '',
  aktiv INTEGER NOT NULL DEFAULT 1 CHECK (aktiv IN (0, 1)),
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (typ = 'unternehmen' OR format = 'pdf')
);

CREATE TABLE artikel (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nummer TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  beschreibung TEXT NOT NULL DEFAULT '',
  einheit TEXT NOT NULL DEFAULT 'C62',
  preis_cent INTEGER NOT NULL,
  preis_brutto INTEGER NOT NULL DEFAULT 0 CHECK (preis_brutto IN (0, 1)),
  steuersatz INTEGER NOT NULL CHECK (steuersatz IN (19, 7, 0)),
  befreiungsgrund TEXT NOT NULL DEFAULT '',
  erloeskonto TEXT NOT NULL CHECK (length(erloeskonto) = 4),
  aktiv INTEGER NOT NULL DEFAULT 1 CHECK (aktiv IN (0, 1)),
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (steuersatz <> 0 OR befreiungsgrund <> '')
);

CREATE TABLE rechnung (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  art TEXT NOT NULL CHECK (art IN ('rechnung', 'korrektur', 'storno', 'altposten')),
  bezug_id INTEGER REFERENCES rechnung(id),
  nummer TEXT UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('entwurf', 'festgeschrieben', 'storniert')),
  kunde_id INTEGER NOT NULL REFERENCES kunde(id),
  betreff TEXT NOT NULL DEFAULT '',
  rechnungsdatum TEXT NOT NULL,
  leistung_von TEXT NOT NULL,
  leistung_bis TEXT,
  faellig_am TEXT,
  preisart TEXT NOT NULL CHECK (preisart IN ('netto', 'brutto')),
  format TEXT NOT NULL CHECK (format IN ('zugferd', 'xrechnung', 'pdf')),
  kaeuferreferenz TEXT,
  kopftext TEXT NOT NULL DEFAULT '',
  fusstext TEXT,
  zahlungstext TEXT,
  netto_cent INTEGER NOT NULL DEFAULT 0,
  steuer_cent INTEGER NOT NULL DEFAULT 0,
  brutto_cent INTEGER NOT NULL DEFAULT 0,
  versteuerung TEXT CHECK (versteuerung IS NULL OR versteuerung IN ('ist', 'soll')),
  daten_json TEXT,
  buchung_id INTEGER REFERENCES buchung(id),
  datei_sha256 TEXT,
  sichtkopie_sha256 TEXT,
  altposten_gebucht INTEGER CHECK (altposten_gebucht IS NULL OR altposten_gebucht IN (0, 1)),
  festgeschrieben_am TEXT,
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (art NOT IN ('korrektur', 'storno') OR bezug_id IS NOT NULL),
  CHECK (status = 'entwurf' OR nummer IS NOT NULL)
);
CREATE INDEX idx_rechnung_kunde ON rechnung(kunde_id);
CREATE INDEX idx_rechnung_buchung ON rechnung(buchung_id);

CREATE TABLE rechnung_position (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rechnung_id INTEGER NOT NULL REFERENCES rechnung(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL,
  artikel_id INTEGER REFERENCES artikel(id),
  text TEXT NOT NULL,
  menge_milli INTEGER NOT NULL CHECK (menge_milli > 0),
  einheit TEXT NOT NULL,
  preis_cent INTEGER NOT NULL,
  steuersatz INTEGER NOT NULL CHECK (steuersatz IN (19, 7, 0)),
  befreiungsgrund TEXT NOT NULL DEFAULT '',
  erloeskonto TEXT NOT NULL,
  netto_cent INTEGER NOT NULL,
  UNIQUE (rechnung_id, pos)
);

CREATE TABLE zahlung_zuordnung (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- SET NULL: eine fremde Zahlung lässt sich nach dem Lösen wieder löschen; die Zuordnungen heben sich dann zu null auf.
  buchung_id INTEGER REFERENCES buchung(id) ON DELETE SET NULL,
  rechnung_id INTEGER REFERENCES rechnung(id),
  kunde_id INTEGER NOT NULL REFERENCES kunde(id),
  art TEXT NOT NULL CHECK (art IN ('zahlung', 'zahlung_storno', 'ausbuchung', 'guthaben', 'verrechnung')),
  datum TEXT NOT NULL,
  betrag_cent INTEGER NOT NULL,
  netto_json TEXT NOT NULL DEFAULT '[]',
  -- 0: Zahlung lag schon als Buchung vor und wurde nur zugeordnet; Lösen storniert sie dann nicht.
  buchung_eigen INTEGER NOT NULL DEFAULT 1 CHECK (buchung_eigen IN (0, 1)),
  -- Eigene Buchung 1766 an 1776 (Ist), wenn die Umbuchung nicht in buchung_id steckt.
  umbuchung_id INTEGER REFERENCES buchung(id),
  -- Gegenzeile beim Lösen: verweist auf die Zeile, die sie aufhebt; je Zeile höchstens einmal lösbar.
  storno_fuer_zuordnung_id INTEGER REFERENCES zahlung_zuordnung(id),
  -- 1: Verrechnung stammt aus dem Guthaben des Kunden (nicht aus Korrektur oder Storno).
  aus_guthaben INTEGER NOT NULL DEFAULT 0 CHECK (aus_guthaben IN (0, 1)),
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (art = 'guthaben' OR rechnung_id IS NOT NULL)
);
CREATE INDEX idx_zuordnung_rechnung ON zahlung_zuordnung(rechnung_id);
CREATE INDEX idx_zuordnung_buchung ON zahlung_zuordnung(buchung_id);
CREATE INDEX idx_zuordnung_umbuchung ON zahlung_zuordnung(umbuchung_id);
CREATE INDEX idx_zuordnung_kunde ON zahlung_zuordnung(kunde_id);
CREATE UNIQUE INDEX idx_zuordnung_storno_fuer ON zahlung_zuordnung(storno_fuer_zuordnung_id) WHERE storno_fuer_zuordnung_id IS NOT NULL;

CREATE TABLE mahnung (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rechnung_id INTEGER NOT NULL REFERENCES rechnung(id),
  stufe INTEGER NOT NULL CHECK (stufe BETWEEN 1 AND 3),
  datum TEXT NOT NULL,
  frist TEXT NOT NULL,
  offen_cent INTEGER NOT NULL,
  text TEXT NOT NULL,
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_mahnung_rechnung ON mahnung(rechnung_id);

-- beleg: mime um application/xml erweitern (XRechnung). Keine Tabelle verweist auf beleg.
CREATE TABLE beleg_neu (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  buchung_id INTEGER NOT NULL REFERENCES buchung(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  dateiname_original TEXT NOT NULL,
  mime TEXT NOT NULL CHECK (mime IN ('application/pdf', 'image/png', 'image/jpeg', 'application/xml')),
  groesse_bytes INTEGER NOT NULL CHECK (groesse_bytes > 0),
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (buchung_id, sha256)
);
INSERT INTO beleg_neu (id, buchung_id, sha256, dateiname_original, mime, groesse_bytes, erstellt_am)
  SELECT id, buchung_id, sha256, dateiname_original, mime, groesse_bytes, erstellt_am FROM beleg;
DROP TABLE beleg;
ALTER TABLE beleg_neu RENAME TO beleg;
CREATE INDEX idx_beleg_sha ON beleg(sha256);
