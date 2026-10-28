-- Assistent (Claude Agent SDK): Unterhaltungen, sichtbarer Verlauf, Anhänge aus dem Chat.
CREATE TABLE agent_unterhaltung (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titel TEXT NOT NULL,
  sdk_session_id TEXT,
  modell TEXT NOT NULL,
  anmeldequelle TEXT NOT NULL DEFAULT 'unbekannt',
  kosten_usd REAL NOT NULL DEFAULT 0,
  budget_usd REAL NOT NULL,
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  geaendert_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE agent_nachricht (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unterhaltung_id INTEGER NOT NULL REFERENCES agent_unterhaltung(id) ON DELETE CASCADE,
  folge INTEGER NOT NULL,
  art TEXT NOT NULL CHECK (art IN ('nutzer', 'assistent', 'werkzeug', 'freigabe', 'rueckfrage', 'runde', 'fehler')),
  inhalt_json TEXT NOT NULL,
  referenz TEXT,
  zeitpunkt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_agent_nachricht_folge ON agent_nachricht (unterhaltung_id, folge);
CREATE INDEX idx_agent_nachricht_referenz ON agent_nachricht (unterhaltung_id, referenz);

CREATE TABLE agent_anhang (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unterhaltung_id INTEGER NOT NULL REFERENCES agent_unterhaltung(id) ON DELETE CASCADE,
  dateiname TEXT NOT NULL,
  mime TEXT NOT NULL CHECK (mime IN ('application/pdf', 'image/png', 'image/jpeg')),
  groesse_bytes INTEGER NOT NULL,
  pfad TEXT NOT NULL,
  beleg_sha256 TEXT,
  erstellt_am TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO einstellung (schluessel, wert) VALUES ('agent_modell', 'claude-opus-5-5');
INSERT OR IGNORE INTO einstellung (schluessel, wert) VALUES ('agent_budget_usd', '5');
