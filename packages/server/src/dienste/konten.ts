import {
  ENTGELT_KONTO,
  GEWINNVORTRAG_KONTO,
  GEWST_ERSTATTUNG_KONTO,
  KST_ERSTATTUNG_KONTO,
  SAMMELKONTO_ERGEBNIS,
  UST_VERRECHNUNG_KONTEN,
  UST_VERRECHNUNG_ZIEL,
  VERLUSTVORTRAG_KONTO,
  type Konto,
  type KontoEingabe,
} from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { KonfliktFehler, NichtGefundenFehler, ValidierungsFehler } from '../fehler';

interface KontoRow {
  id: number;
  nummer: string;
  name: string;
  typ: Konto['typ'];
  taxonomie_position: string | null;
  aktiv: 0 | 1;
}
const mapKonto = (r: KontoRow): Konto => ({ id: r.id, nummer: r.nummer, name: r.name, typ: r.typ, taxonomiePosition: r.taxonomie_position, aktiv: r.aktiv === 1 });

/** Konten, auf die Abschluss, Steuerrückstellung, Steuerschlüssel und Bank-Import selbst buchen; sie bleiben immer aktiv. */
const SYSTEMKONTEN = new Set<string>([
  SAMMELKONTO_ERGEBNIS,
  GEWINNVORTRAG_KONTO,
  VERLUSTVORTRAG_KONTO,
  UST_VERRECHNUNG_ZIEL,
  ENTGELT_KONTO,
  '0955',
  KST_ERSTATTUNG_KONTO,
  GEWST_ERSTATTUNG_KONTO,
  '2200',
  '2208',
  '4320',
  ...UST_VERRECHNUNG_KONTEN,
]);

function hole(db: Db, nummer: string): KontoRow | undefined {
  return db.prepare('SELECT * FROM konto WHERE nummer = ?').get(nummer) as KontoRow | undefined;
}

export function leseKonten(db: Db, nurAktive = false): Konto[] {
  const rows = db.prepare(`SELECT * FROM konto ${nurAktive ? 'WHERE aktiv = 1' : ''} ORDER BY nummer`).all() as KontoRow[];
  return rows.map(mapKonto);
}

export function kontoAnlegen(db: Db, e: KontoEingabe): Konto {
  if (hole(db, e.nummer)) throw new KonfliktFehler(`Konto ${e.nummer} existiert bereits`);
  db.prepare('INSERT INTO konto (nummer, name, typ, taxonomie_position, aktiv) VALUES (?, ?, ?, ?, ?)').run(e.nummer, e.name, e.typ, e.taxonomiePosition, e.aktiv ? 1 : 0);
  return mapKonto(hole(db, e.nummer)!);
}

/** Grund, warum das Konto nicht deaktiviert werden darf, oder null. */
export function deaktivierungsSperre(db: Db, nummer: string): string | null {
  if (SYSTEMKONTEN.has(nummer)) return 'die App bucht selbst darauf';
  const offeneJahre = (
    db
      .prepare(
        `SELECT DISTINCT g.jahr FROM buchungszeile z JOIN konto k ON k.id = z.konto_id JOIN buchung b ON b.id = z.buchung_id
         JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id WHERE k.nummer = ? AND g.status <> 'abgeschlossen' ORDER BY g.jahr`,
      )
      .all(nummer) as { jahr: number }[]
  ).map((r) => r.jahr);
  if (offeneJahre.length > 0) return `es hat Buchungen im offenen Jahr ${offeneJahre.join(', ')}`;
  const vorlage = db
    .prepare(`SELECT v.name FROM vorlage v JOIN konto k ON k.id IN (v.gegenkonto_id, v.finanzkonto_id) WHERE k.nummer = ? ORDER BY v.id`)
    .get(nummer) as { name: string } | undefined;
  if (vorlage) return `es wird in der Vorlage „${vorlage.name}“ verwendet`;
  const profil = db.prepare(`SELECT p.name FROM bankimport_profil p JOIN konto k ON k.id = p.finanzkonto_id WHERE k.nummer = ?`).get(nummer) as { name: string } | undefined;
  if (profil) return `es ist das Finanzkonto des Bank-Import-Profils „${profil.name}“`;
  const anlage = db
    .prepare(`SELECT a.bezeichnung FROM anlage a JOIN konto k ON k.id IN (a.konto_id, a.afa_konto_id) WHERE k.nummer = ? ORDER BY a.id`)
    .get(nummer) as { bezeichnung: string } | undefined;
  if (anlage) return `es wird von der Anlage „${anlage.bezeichnung}“ verwendet`;
  return null;
}

/** Ändert Name, Typ und Aktiv-Kennzeichen; der Typ nur ohne Buchungen, Deaktivieren nur ohne Sperre. */
export function kontoAendern(db: Db, nummer: string, e: KontoEingabe): Konto {
  if (e.nummer !== nummer) throw new ValidierungsFehler('Kontonummer kann nicht geändert werden');
  const alt = hole(db, nummer);
  if (!alt) throw new NichtGefundenFehler(`Konto ${nummer}`);
  if (e.typ !== alt.typ && db.prepare('SELECT 1 FROM buchungszeile WHERE konto_id = ? LIMIT 1').get(alt.id)) {
    throw new ValidierungsFehler(`Der Kontotyp von ${nummer} kann nicht geändert werden, weil schon Buchungen darauf stehen`);
  }
  if (alt.aktiv === 1 && !e.aktiv) {
    const grund = deaktivierungsSperre(db, nummer);
    if (grund) throw new ValidierungsFehler(`Konto ${nummer} kann nicht deaktiviert werden: ${grund}`);
  }
  db.prepare('UPDATE konto SET name = ?, typ = ?, taxonomie_position = ?, aktiv = ?, geaendert_am = ? WHERE nummer = ?').run(e.name, e.typ, e.taxonomiePosition, e.aktiv ? 1 : 0, new Date().toISOString(), nummer);
  return mapKonto(hole(db, nummer)!);
}
