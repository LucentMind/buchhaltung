// packages/server/src/dienste/projekte.ts
import {
  KontoKategorieSchema, ProjektEingabeSchema, ProjektEinstellungSchema, SammelZuordnungSchema, standardKategorie,
  type Kategorie, type KontoKategorieZeile, type KontoTyp, type Projekt, type ProjektEinstellung, type SammelErgebnis,
} from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { KonfliktFehler, NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import { hatGuvZeile, setzeProjekt } from './projektZuordnung';

interface Row { id: number; name: string; kuerzel: string; ton: number; beschreibung: string; status: Projekt['status']; start_datum: string; ende_datum: string | null }
const map = (r: Row): Projekt => ({ id: r.id, name: r.name, kuerzel: r.kuerzel, ton: r.ton, beschreibung: r.beschreibung, status: r.status, startDatum: r.start_datum, endeDatum: r.ende_datum });

export function leseProjekte(db: Db): Projekt[] {
  return (db.prepare('SELECT * FROM projekt ORDER BY start_datum, id').all() as Row[]).map(map);
}

export function holeProjekt(db: Db, id: number): Projekt {
  const r = db.prepare('SELECT * FROM projekt WHERE id = ?').get(id) as Row | undefined;
  if (!r) throw new NichtGefundenFehler(`Projekt ${id}`);
  return map(r);
}

function pruefeEindeutig(db: Db, name: string, kuerzel: string, ausserId: number): void {
  if (db.prepare('SELECT 1 FROM projekt WHERE name = ? AND id <> ?').get(name, ausserId)) throw new KonfliktFehler(`Projekt „${name}“ existiert bereits`);
  if (db.prepare('SELECT 1 FROM projekt WHERE kuerzel = ? AND id <> ?').get(kuerzel, ausserId)) throw new KonfliktFehler(`Kürzel ${kuerzel} ist bereits vergeben`);
}

export function projektAnlegen(db: Db, eingabe: unknown): Projekt {
  const e = ProjektEingabeSchema.parse(eingabe);
  pruefeEindeutig(db, e.name, e.kuerzel, -1);
  const info = db
    .prepare('INSERT INTO projekt (name, kuerzel, ton, beschreibung, status, start_datum, ende_datum) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(e.name, e.kuerzel, e.ton, e.beschreibung, e.status, e.startDatum, e.endeDatum);
  return holeProjekt(db, Number(info.lastInsertRowid));
}

export function projektAendern(db: Db, id: number, eingabe: unknown): Projekt {
  holeProjekt(db, id);
  const e = ProjektEingabeSchema.parse(eingabe);
  pruefeEindeutig(db, e.name, e.kuerzel, id);
  db.prepare('UPDATE projekt SET name = ?, kuerzel = ?, ton = ?, beschreibung = ?, status = ?, start_datum = ?, ende_datum = ?, geaendert_am = ? WHERE id = ?')
    .run(e.name, e.kuerzel, e.ton, e.beschreibung, e.status, e.startDatum, e.endeDatum, new Date().toISOString(), id);
  return holeProjekt(db, id);
}

const VERWEISE: [string, string][] = [
  ['SELECT COUNT(*) AS n FROM buchung_projekt WHERE projekt_id = ?', 'Buchungen'],
  ['SELECT COUNT(*) AS n FROM rechnung WHERE projekt_id = ?', 'Rechnungen'],
  ['SELECT COUNT(*) AS n FROM kunde WHERE standard_projekt_id = ?', 'Kunden'],
  ['SELECT COUNT(*) AS n FROM vorlage WHERE projekt_id = ?', 'Vorlagen'],
  ['SELECT COUNT(*) AS n FROM anlage WHERE projekt_id = ?', 'Anlagen'],
];

export function projektLoeschen(db: Db, id: number): void {
  const p = holeProjekt(db, id);
  const belegt = VERWEISE.map(([sql, was]) => [(db.prepare(sql).get(id) as { n: number }).n, was] as const).filter(([n]) => n > 0).map(([n, was]) => `${n} ${was}`);
  if (belegt.length > 0) throw new KonfliktFehler(`Projekt „${p.name}“ wird noch verwendet (${belegt.join(', ')}); Status „beendet“ setzen statt löschen`);
  db.prepare('DELETE FROM projekt WHERE id = ?').run(id);
}

/** Ordnet viele Buchungen einem Projekt (oder allgemein) zu; Buchungen ohne Erfolgskonto werden übersprungen und gezählt. */
export function sammelZuordnen(db: Db, eingabe: unknown, quelle: 'sammel' | 'agent' = 'sammel'): SammelErgebnis {
  const e = SammelZuordnungSchema.parse(eingabe);
  if (e.projektId !== null) {
    const p = holeProjekt(db, e.projektId);
    if (p.status !== 'aktiv') throw new ValidierungsFehler(`Projekt „${p.name}“ ist nicht aktiv`);
  }
  return db.transaction(() => {
    const ergebnis: SammelErgebnis = { zugeordnet: 0, unveraendert: 0, ohneErfolgskonto: 0 };
    for (const id of new Set(e.buchungIds)) {
      if (!db.prepare('SELECT 1 FROM buchung WHERE id = ?').get(id)) throw new NichtGefundenFehler(`Buchung ${id}`);
      if (!hatGuvZeile(db, id)) {
        ergebnis.ohneErfolgskonto++;
        continue;
      }
      // Storno-Partner gehen mit; steht der Partner auch in der Liste, zählt er als unverändert.
      if (setzeProjekt(db, id, e.projektId, quelle, { pruefeAktiv: false })) ergebnis.zugeordnet++;
      else ergebnis.unveraendert++;
    }
    return ergebnis;
  })();
}

export function kategorieUeberschreibungen(db: Db): Map<string, Kategorie> {
  const rows = db.prepare('SELECT k.nummer, kk.kategorie FROM konto_kategorie kk JOIN konto k ON k.id = kk.konto_id').all() as { nummer: string; kategorie: Kategorie }[];
  return new Map(rows.map((r) => [r.nummer, r.kategorie]));
}

export function leseKontoKategorien(db: Db): KontoKategorieZeile[] {
  const ueber = kategorieUeberschreibungen(db);
  const konten = db.prepare(`SELECT nummer, name, typ FROM konto WHERE typ IN ('aufwand', 'ertrag') ORDER BY nummer`).all() as { nummer: string; name: string; typ: 'aufwand' | 'ertrag' }[];
  return konten.flatMap((k) => {
    const standard = standardKategorie(k.nummer, k.typ);
    if (standard === null) return [];
    const u = ueber.get(k.nummer);
    return [{ konto: k.nummer, name: k.name, typ: k.typ, standard, kategorie: u ?? standard, ueberschrieben: u !== undefined }];
  });
}

/** null oder die Standardkategorie entfernt die Überschreibung. */
export function setzeKontoKategorie(db: Db, nummer: string, eingabe: unknown): KontoKategorieZeile {
  const { kategorie } = KontoKategorieSchema.parse(eingabe);
  const k = db.prepare('SELECT id, typ FROM konto WHERE nummer = ?').get(nummer) as { id: number; typ: KontoTyp } | undefined;
  if (!k) throw new NichtGefundenFehler(`Konto ${nummer}`);
  const standard = standardKategorie(nummer, k.typ);
  if (standard === null) throw new ValidierungsFehler(`Konto ${nummer} ist kein Erfolgskonto mit Kategorie`);
  if (kategorie === null || kategorie === standard) db.prepare('DELETE FROM konto_kategorie WHERE konto_id = ?').run(k.id);
  else db.prepare('INSERT INTO konto_kategorie (konto_id, kategorie) VALUES (?, ?) ON CONFLICT(konto_id) DO UPDATE SET kategorie = excluded.kategorie').run(k.id, kategorie);
  return leseKontoKategorien(db).find((z) => z.konto === nummer)!;
}

const STARTJAHR = 'projekt_umlage_startjahr';

export function leseProjektEinstellung(db: Db): ProjektEinstellung {
  const r = db.prepare('SELECT wert FROM einstellung WHERE schluessel = ?').get(STARTJAHR) as { wert: string } | undefined;
  return { umlageStartjahr: r ? Number(r.wert) : 2025 };
}

export function schreibeProjektEinstellung(db: Db, eingabe: unknown): ProjektEinstellung {
  const e = ProjektEinstellungSchema.parse(eingabe);
  db.prepare('INSERT OR REPLACE INTO einstellung (schluessel, wert) VALUES (?, ?)').run(STARTJAHR, String(e.umlageStartjahr));
  return leseProjektEinstellung(db);
}
