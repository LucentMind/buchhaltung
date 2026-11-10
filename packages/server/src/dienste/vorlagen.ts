import { steuerschluesselNachCode, VorlageEingabeSchema, type Vorlage, type VorlageEingabe } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { KonfliktFehler, NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import { pruefeProjektWaehlbar } from './projektZuordnung';

interface Row {
  id: number;
  name: string;
  text_muster: string;
  gegenkonto: string;
  gegenkonto_name: string;
  finanzkonto: string;
  finanzkonto_name: string;
  richtung: Vorlage['richtung'];
  steuerschluessel: Vorlage['steuerschluessel'] | null;
  import_regex: string | null;
  projekt_id: number | null;
}

const SELECT = `SELECT v.id, v.name, v.text_muster, g.nummer AS gegenkonto, g.name AS gegenkonto_name, f.nummer AS finanzkonto, f.name AS finanzkonto_name,
  v.richtung, s.code AS steuerschluessel, v.import_regex, v.projekt_id
  FROM vorlage v JOIN konto g ON g.id = v.gegenkonto_id JOIN konto f ON f.id = v.finanzkonto_id
  LEFT JOIN steuerschluessel s ON s.id = v.steuerschluessel_id`;

const mapRow = (r: Row): Vorlage => ({
  id: r.id,
  name: r.name,
  textMuster: r.text_muster,
  gegenkonto: r.gegenkonto,
  gegenkontoName: r.gegenkonto_name,
  finanzkonto: r.finanzkonto,
  finanzkontoName: r.finanzkonto_name,
  richtung: r.richtung,
  steuerschluessel: r.steuerschluessel ?? 'KEIN',
  importRegex: r.import_regex,
  projektId: r.projekt_id,
});

export function leseVorlagen(db: Db): Vorlage[] {
  return (db.prepare(`${SELECT} ORDER BY v.id`).all() as Row[]).map(mapRow);
}

export function holeVorlage(db: Db, id: number): Vorlage {
  const r = db.prepare(`${SELECT} WHERE v.id = ?`).get(id) as Row | undefined;
  if (!r) throw new NichtGefundenFehler(`Vorlage ${id}`);
  return mapRow(r);
}

function ids(db: Db, e: VorlageEingabe): { gegen: number; finanz: number; schluessel: number } {
  const konto = db.prepare('SELECT id FROM konto WHERE nummer = ? AND aktiv = 1');
  const gegen = konto.get(e.gegenkonto) as { id: number } | undefined;
  const finanz = konto.get(e.finanzkonto) as { id: number } | undefined;
  const schluessel = db.prepare('SELECT id FROM steuerschluessel WHERE code = ?').get(e.steuerschluessel) as { id: number } | undefined;
  if (!gegen) throw new ValidierungsFehler(`Gegenkonto ${e.gegenkonto} existiert nicht oder ist inaktiv`);
  if (!finanz) throw new ValidierungsFehler(`Finanzkonto ${e.finanzkonto} existiert nicht oder ist inaktiv`);
  if (!schluessel) throw new ValidierungsFehler(`Steuerschlüssel ${e.steuerschluessel} unbekannt`);
  if (steuerschluesselNachCode(e.steuerschluessel).nurRechnung) throw new ValidierungsFehler(`Steuerschlüssel ${e.steuerschluessel} ist Rechnungen vorbehalten (Ist-Versteuerung)`);
  return { gegen: gegen.id, finanz: finanz.id, schluessel: schluessel.id };
}

function pruefeNameFrei(db: Db, name: string, ausserId: number | null): void {
  const t = db.prepare('SELECT id FROM vorlage WHERE name = ?').get(name) as { id: number } | undefined;
  if (t && t.id !== ausserId) throw new KonfliktFehler(`Vorlage „${name}“ existiert bereits`);
}

export function erstelleVorlage(db: Db, e: VorlageEingabe): Vorlage {
  pruefeNameFrei(db, e.name, null);
  pruefeProjektWaehlbar(db, e.projektId);
  const k = ids(db, e);
  const info = db
    .prepare(`INSERT INTO vorlage (name, text_muster, gegenkonto_id, finanzkonto_id, richtung, steuerschluessel_id, import_regex, projekt_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(e.name, e.textMuster, k.gegen, k.finanz, e.richtung, k.schluessel, e.importRegex || null, e.projektId);
  return holeVorlage(db, Number(info.lastInsertRowid));
}

export function aendereVorlage(db: Db, id: number, e: VorlageEingabe): Vorlage {
  const alt = holeVorlage(db, id);
  pruefeNameFrei(db, e.name, id);
  pruefeProjektWaehlbar(db, e.projektId, alt.projektId);
  const k = ids(db, e);
  db.prepare(
    `UPDATE vorlage SET name = ?, text_muster = ?, gegenkonto_id = ?, finanzkonto_id = ?, richtung = ?, steuerschluessel_id = ?, import_regex = ?, projekt_id = ?, geaendert_am = ? WHERE id = ?`,
  ).run(e.name, e.textMuster, k.gegen, k.finanz, e.richtung, k.schluessel, e.importRegex || null, e.projektId, new Date().toISOString(), id);
  return holeVorlage(db, id);
}

/** Roheingabe einer Änderung prüfen. Fehlt `projektId` ganz, bleibt das gespeicherte Projekt; ein ausdrückliches `null` heißt „Allgemein“. */
export function parseVorlageAenderung(db: Db, id: number, roh: unknown): VorlageEingabe {
  const e = VorlageEingabeSchema.parse(roh);
  const gesendet = typeof roh === 'object' && roh !== null && Object.prototype.hasOwnProperty.call(roh, 'projektId');
  return gesendet ? e : { ...e, projektId: holeVorlage(db, id).projektId };
}

export function loescheVorlage(db: Db, id: number): void {
  const info = db.prepare('DELETE FROM vorlage WHERE id = ?').run(id);
  if (info.changes === 0) throw new NichtGefundenFehler(`Vorlage ${id}`);
}

/** Erste Vorlage (nach Id), deren Regex auf den Text passt und deren Richtung stimmt. */
export function vorlageVorschlag(db: Db, text: string, richtung: Vorlage['richtung']): Vorlage | null {
  for (const v of leseVorlagen(db)) {
    if (v.richtung !== richtung || !v.importRegex) continue;
    let re: RegExp;
    try {
      re = new RegExp(v.importRegex, 'i');
    } catch {
      continue;
    }
    if (re.test(text)) return v;
  }
  return null;
}
