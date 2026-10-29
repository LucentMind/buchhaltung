import { ArtikelEingabeSchema, type Artikel } from '@buchhaltung/shared';
import type { Db } from '../../db/connect';
import { NichtGefundenFehler, ValidierungsFehler } from '../../fehler';

interface Row {
  id: number; nummer: string; name: string; beschreibung: string; einheit: Artikel['einheit']; preis_cent: number; preis_brutto: 0 | 1;
  steuersatz: Artikel['steuersatz']; befreiungsgrund: string; erloeskonto: string; aktiv: 0 | 1;
}

const map = (r: Row): Artikel => ({
  id: r.id, nummer: r.nummer, name: r.name, beschreibung: r.beschreibung, einheit: r.einheit, preisCent: r.preis_cent, preisBrutto: r.preis_brutto === 1,
  steuersatz: r.steuersatz, befreiungsgrund: r.befreiungsgrund, erloeskonto: r.erloeskonto, aktiv: r.aktiv === 1,
});

export function pruefeErloeskonto(db: Db, nummer: string): void {
  const k = db.prepare('SELECT aktiv FROM konto WHERE nummer = ?').get(nummer) as { aktiv: 0 | 1 } | undefined;
  if (!k) throw new ValidierungsFehler(`Konto ${nummer} existiert nicht`);
  if (k.aktiv === 0) throw new ValidierungsFehler(`Konto ${nummer} ist inaktiv`);
}

export function leseArtikelListe(db: Db, nurAktive = false): Artikel[] {
  return (db.prepare(`SELECT * FROM artikel ${nurAktive ? 'WHERE aktiv = 1' : ''} ORDER BY name, id`).all() as Row[]).map(map);
}

export function leseArtikel(db: Db, id: number): Artikel {
  const r = db.prepare('SELECT * FROM artikel WHERE id = ?').get(id) as Row | undefined;
  if (!r) throw new NichtGefundenFehler(`Artikel ${id}`);
  return map(r);
}

function pruefeNummerFrei(db: Db, nummer: string, ausserId: number | null): void {
  const t = db.prepare('SELECT id FROM artikel WHERE nummer = ?').get(nummer) as { id: number } | undefined;
  if (t && t.id !== ausserId) throw new ValidierungsFehler(`Artikelnummer ${nummer} ist bereits vergeben`);
}

export function artikelAnlegen(db: Db, eingabe: unknown): Artikel {
  const a = ArtikelEingabeSchema.parse(eingabe);
  pruefeErloeskonto(db, a.erloeskonto);
  return db.transaction(() => {
    const naechste = (db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM artikel').get() as { n: number }).n;
    const nummer = a.nummer && a.nummer !== '' ? a.nummer : `A-${String(naechste).padStart(4, '0')}`;
    pruefeNummerFrei(db, nummer, null);
    const info = db
      .prepare('INSERT INTO artikel (nummer, name, beschreibung, einheit, preis_cent, preis_brutto, steuersatz, befreiungsgrund, erloeskonto, aktiv) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(nummer, a.name, a.beschreibung, a.einheit, a.preisCent, a.preisBrutto ? 1 : 0, a.steuersatz, a.befreiungsgrund, a.erloeskonto, a.aktiv ? 1 : 0);
    return leseArtikel(db, Number(info.lastInsertRowid));
  })();
}

export function artikelAendern(db: Db, id: number, eingabe: unknown): Artikel {
  const alt = leseArtikel(db, id);
  const a = ArtikelEingabeSchema.parse(eingabe);
  pruefeErloeskonto(db, a.erloeskonto);
  const nummer = a.nummer && a.nummer !== '' ? a.nummer : alt.nummer;
  pruefeNummerFrei(db, nummer, id);
  db.prepare('UPDATE artikel SET nummer = ?, name = ?, beschreibung = ?, einheit = ?, preis_cent = ?, preis_brutto = ?, steuersatz = ?, befreiungsgrund = ?, erloeskonto = ?, aktiv = ?, geaendert_am = ? WHERE id = ?')
    .run(nummer, a.name, a.beschreibung, a.einheit, a.preisCent, a.preisBrutto ? 1 : 0, a.steuersatz, a.befreiungsgrund, a.erloeskonto, a.aktiv ? 1 : 0, new Date().toISOString(), id);
  return leseArtikel(db, id);
}

export function artikelLoeschen(db: Db, id: number): void {
  leseArtikel(db, id);
  if (db.prepare('SELECT 1 FROM rechnung_position WHERE artikel_id = ? LIMIT 1').get(id)) throw new ValidierungsFehler('Der Artikel wird in Rechnungen verwendet; deaktivieren statt löschen');
  db.prepare('DELETE FROM artikel WHERE id = ?').run(id);
}
