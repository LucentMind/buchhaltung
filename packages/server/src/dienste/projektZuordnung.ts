// packages/server/src/dienste/projektZuordnung.ts
import type { Db } from '../db/connect';
import { NichtGefundenFehler, ValidierungsFehler } from '../fehler';

export type ProjektQuelle = 'erfassung' | 'umhaengen' | 'sammel' | 'storno' | 'rechnung' | 'vorlage' | 'bankimport' | 'anlage' | 'agent';

export function projektVon(db: Db, buchungId: number): number | null {
  const r = db.prepare('SELECT projekt_id FROM buchung_projekt WHERE buchung_id = ?').get(buchungId) as { projekt_id: number } | undefined;
  return r?.projekt_id ?? null;
}

export function hatGuvZeile(db: Db, buchungId: number): boolean {
  return db
    .prepare(`SELECT 1 FROM buchungszeile z JOIN konto k ON k.id = z.konto_id JOIN buchung b ON b.id = z.buchung_id
              WHERE z.buchung_id = ? AND k.typ IN ('aufwand', 'ertrag') AND COALESCE(b.abschluss_schritt, '') <> 'ergebnis' LIMIT 1`)
    .get(buchungId) !== undefined;
}

/** Projekt der Vorlage, aber nur wenn es noch aktiv ist. */
export function vorlageProjekt(db: Db, vorlageId: number | null): number | null {
  if (vorlageId === null) return null;
  const r = db.prepare(`SELECT v.projekt_id FROM vorlage v JOIN projekt p ON p.id = v.projekt_id WHERE v.id = ? AND p.status = 'aktiv'`).get(vorlageId) as { projekt_id: number | null } | undefined;
  return r?.projekt_id ?? null;
}

/** Für Vorgabefelder (Vorlage, Kunde, Rechnung, Anlage): Projekt muss existieren und aktiv sein, außer es ist schon gesetzt. */
export function pruefeProjektWaehlbar(db: Db, projektId: number | null, bisher: number | null = null): void {
  if (projektId === null || projektId === bisher) return;
  const p = db.prepare('SELECT name, status FROM projekt WHERE id = ?').get(projektId) as { name: string; status: string } | undefined;
  if (!p) throw new NichtGefundenFehler(`Projekt ${projektId}`);
  if (p.status !== 'aktiv') throw new ValidierungsFehler(`Projekt „${p.name}“ ist nicht aktiv`);
}

/** Storno-Partner: das Original einer Stornobuchung und die Stornos eines Originals. */
function partner(db: Db, buchungId: number): number[] {
  return (db
    .prepare(`SELECT storno_fuer_id AS id FROM buchung WHERE id = ? AND storno_fuer_id IS NOT NULL
              UNION SELECT id FROM buchung WHERE storno_fuer_id = ?`)
    .all(buchungId, buchungId) as { id: number }[]).map((r) => r.id);
}

/**
 * Setzt das Projekt einer Buchung (null = allgemein) samt Storno-Partnern. Prüft Erfolgskonto und Projektstatus,
 * schreibt projekt_verlauf. Ändert weder Buchung noch Änderungsprotokoll und gilt deshalb auch in abgeschlossenen Jahren.
 */
export function setzeProjekt(db: Db, buchungId: number, projektId: number | null, quelle: ProjektQuelle, optionen: { pruefeAktiv?: boolean; jetzt?: () => number } = {}): boolean {
  if (!db.prepare('SELECT 1 FROM buchung WHERE id = ?').get(buchungId)) throw new NichtGefundenFehler(`Buchung ${buchungId}`);
  if (projektId !== null) {
    const p = db.prepare('SELECT name, status FROM projekt WHERE id = ?').get(projektId) as { name: string; status: string } | undefined;
    if (!p) throw new NichtGefundenFehler(`Projekt ${projektId}`);
    const bisher = projektVon(db, buchungId);
    if ((optionen.pruefeAktiv ?? true) && p.status !== 'aktiv' && bisher !== projektId) throw new ValidierungsFehler(`Projekt „${p.name}“ ist nicht aktiv`);
    if (!hatGuvZeile(db, buchungId)) throw new ValidierungsFehler('Die Buchung hat keine Zeile auf einem Erfolgskonto; ein Projekt gilt nur für Erträge und Aufwendungen');
  }
  const zeitpunkt = new Date((optionen.jetzt ?? Date.now)()).toISOString();
  return db.transaction(() => {
    let geaendert = false;
    for (const [id, q] of [[buchungId, quelle], ...partner(db, buchungId).map((p) => [p, 'storno'] as const)] as [number, ProjektQuelle][]) {
      const alt = projektVon(db, id);
      if (alt === projektId) continue;
      if (projektId === null) db.prepare('DELETE FROM buchung_projekt WHERE buchung_id = ?').run(id);
      else db.prepare('INSERT INTO buchung_projekt (buchung_id, projekt_id) VALUES (?, ?) ON CONFLICT(buchung_id) DO UPDATE SET projekt_id = excluded.projekt_id').run(id, projektId);
      db.prepare('INSERT INTO projekt_verlauf (zeitpunkt, buchung_id, projekt_alt_id, projekt_neu_id, quelle) VALUES (?, ?, ?, ?, ?)').run(zeitpunkt, id, alt, projektId, q);
      geaendert = true;
    }
    return geaendert;
  })();
}
