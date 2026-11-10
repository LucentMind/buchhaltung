import { KundeEingabeSchema, type Kunde } from '@buchhaltung/shared';
import type { Db } from '../../db/connect';
import { NichtGefundenFehler, ValidierungsFehler } from '../../fehler';
import { pruefeProjektWaehlbar } from '../projektZuordnung';
import { vergebeNummer } from './einstellung';

interface Row {
  id: number; nummer: string; typ: Kunde['typ']; name: string; zusatz: string; ansprechpartner: string; strasse: string; hausnummer: string; plz: string; ort: string;
  email: string; ust_id: string; kaeuferreferenz: string; format: Kunde['format']; zahlungsziel_tage: number | null; notiz: string; aktiv: 0 | 1;
  standard_projekt_id: number | null;
}

const map = (r: Row): Kunde => ({
  id: r.id, nummer: r.nummer, typ: r.typ, name: r.name, zusatz: r.zusatz, ansprechpartner: r.ansprechpartner, strasse: r.strasse, hausnummer: r.hausnummer,
  plz: r.plz, ort: r.ort, email: r.email, ustId: r.ust_id, kaeuferreferenz: r.kaeuferreferenz, format: r.format, zahlungszielTage: r.zahlungsziel_tage,
  notiz: r.notiz, aktiv: r.aktiv === 1, standardProjektId: r.standard_projekt_id,
});

export function leseKunden(db: Db, nurAktive = false): Kunde[] {
  return (db.prepare(`SELECT * FROM kunde ${nurAktive ? 'WHERE aktiv = 1' : ''} ORDER BY name, id`).all() as Row[]).map(map);
}

export function leseKunde(db: Db, id: number): Kunde {
  const r = db.prepare('SELECT * FROM kunde WHERE id = ?').get(id) as Row | undefined;
  if (!r) throw new NichtGefundenFehler(`Kunde ${id}`);
  return map(r);
}

function pruefeNummerFrei(db: Db, nummer: string, ausserId: number | null): void {
  const t = db.prepare('SELECT id FROM kunde WHERE nummer = ?').get(nummer) as { id: number } | undefined;
  if (t && t.id !== ausserId) throw new ValidierungsFehler(`Kundennummer ${nummer} ist bereits vergeben`);
}

export function kundeAnlegen(db: Db, eingabe: unknown, jahr: number): Kunde {
  const k = KundeEingabeSchema.parse(eingabe);
  pruefeProjektWaehlbar(db, k.standardProjektId);
  return db.transaction(() => {
    let nummer = k.nummer ?? '';
    if (nummer === '') {
      // Von Hand vergebene Nummern überspringen.
      do nummer = vergebeNummer(db, 'kunde', jahr);
      while (db.prepare('SELECT 1 FROM kunde WHERE nummer = ?').get(nummer));
    } else pruefeNummerFrei(db, nummer, null);
    const info = db
      .prepare(
        `INSERT INTO kunde (nummer, typ, name, zusatz, ansprechpartner, strasse, hausnummer, plz, ort, email, ust_id, kaeuferreferenz, format, zahlungsziel_tage, notiz, aktiv, standard_projekt_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(nummer, k.typ, k.name, k.zusatz, k.ansprechpartner, k.strasse, k.hausnummer, k.plz, k.ort, k.email, k.ustId, k.kaeuferreferenz, k.format, k.zahlungszielTage, k.notiz, k.aktiv ? 1 : 0, k.standardProjektId);
    return leseKunde(db, Number(info.lastInsertRowid));
  })();
}

export function kundeAendern(db: Db, id: number, eingabe: unknown): Kunde {
  const alt = leseKunde(db, id);
  const k = KundeEingabeSchema.parse(eingabe);
  pruefeProjektWaehlbar(db, k.standardProjektId, alt.standardProjektId);
  const nummer = k.nummer && k.nummer !== '' ? k.nummer : alt.nummer;
  pruefeNummerFrei(db, nummer, id);
  db.prepare(
    `UPDATE kunde SET nummer = ?, typ = ?, name = ?, zusatz = ?, ansprechpartner = ?, strasse = ?, hausnummer = ?, plz = ?, ort = ?, email = ?, ust_id = ?,
       kaeuferreferenz = ?, format = ?, zahlungsziel_tage = ?, notiz = ?, aktiv = ?, standard_projekt_id = ?, geaendert_am = ? WHERE id = ?`,
  ).run(nummer, k.typ, k.name, k.zusatz, k.ansprechpartner, k.strasse, k.hausnummer, k.plz, k.ort, k.email, k.ustId, k.kaeuferreferenz, k.format, k.zahlungszielTage,
    k.notiz, k.aktiv ? 1 : 0, k.standardProjektId, new Date().toISOString(), id);
  return leseKunde(db, id);
}

export function kundeLoeschen(db: Db, id: number): void {
  leseKunde(db, id);
  if (db.prepare('SELECT 1 FROM rechnung WHERE kunde_id = ? LIMIT 1').get(id)) throw new ValidierungsFehler('Der Kunde hat Rechnungen; deaktivieren statt löschen');
  db.prepare('DELETE FROM kunde WHERE id = ?').run(id);
}
