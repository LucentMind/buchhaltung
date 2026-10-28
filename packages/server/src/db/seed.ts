import { SKR03_VORBELEGT, STEUERSCHLUESSEL, VORLAGEN_VORBELEGT, type KontoTyp } from '@buchhaltung/shared';
import { taxonomieVorschlag } from '@buchhaltung/shared/taxonomie';
import type { Db } from './connect';

/** Spielt vorbelegte Konten, Steuerschlüssel und Vorlagen ein; vorhandene Zeilen bleiben unverändert.
 *  Die Standardvorlagen werden nur einmal eingespielt (gemerkt in einstellung.vorlagen_vorbelegt),
 *  damit gelöschte oder umbenannte Vorlagen beim nächsten Start nicht zurückkehren. */
export function seed(db: Db): void {
  const kontoInsert = db.prepare(
    `INSERT OR IGNORE INTO konto (nummer, name, typ, taxonomie_position, aktiv)
     VALUES (@nummer, @name, @typ, @taxonomiePosition, @aktiv)`,
  );
  const kontoId = db.prepare('SELECT id FROM konto WHERE nummer = ?');
  const schluesselInsert = db.prepare(
    `INSERT OR IGNORE INTO steuerschluessel (code, bezeichnung, satz_prozent, steuerkonto_id) VALUES (?, ?, ?, ?)`,
  );
  const schluesselId = db.prepare('SELECT id FROM steuerschluessel WHERE code = ?');
  const vorlageInsert = db.prepare(
    `INSERT OR IGNORE INTO vorlage (name, text_muster, gegenkonto_id, finanzkonto_id, richtung, steuerschluessel_id, import_regex)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const vorlagenVorbelegt = db.prepare(`SELECT 1 FROM einstellung WHERE schluessel = 'vorlagen_vorbelegt'`);
  const merkeVorlagenVorbelegt = db.prepare(`INSERT OR REPLACE INTO einstellung (schluessel, wert) VALUES ('vorlagen_vorbelegt', '1')`);
  db.transaction(() => {
    for (const k of SKR03_VORBELEGT) {
      kontoInsert.run({ nummer: k.nummer, name: k.name, typ: k.typ, taxonomiePosition: k.taxonomiePosition, aktiv: k.aktiv ? 1 : 0 });
    }
    // Konten ohne Taxonomie-Position erhalten den Standardvorschlag; vom Benutzer gesetzte Positionen bleiben.
    const ohnePosition = db.prepare('SELECT nummer, typ FROM konto WHERE taxonomie_position IS NULL').all() as { nummer: string; typ: KontoTyp }[];
    const setzePosition = db.prepare('UPDATE konto SET taxonomie_position = ? WHERE nummer = ?');
    for (const k of ohnePosition) {
      const v = taxonomieVorschlag(k.nummer, k.typ);
      if (v) setzePosition.run(v, k.nummer);
    }
    for (const s of STEUERSCHLUESSEL) {
      const steuerkonto = s.steuerkonto ? (kontoId.get(s.steuerkonto) as { id: number } | undefined) : undefined;
      if (s.steuerkonto && !steuerkonto) throw new Error(`Steuerkonto ${s.steuerkonto} für ${s.code} fehlt`);
      if (s.umsatzsteuerkonto && !kontoId.get(s.umsatzsteuerkonto)) throw new Error(`Umsatzsteuerkonto ${s.umsatzsteuerkonto} für ${s.code} fehlt`);
      schluesselInsert.run(s.code, s.bezeichnung, s.satzProzent, steuerkonto?.id ?? null);
    }
    if (vorlagenVorbelegt.get()) return;
    for (const v of VORLAGEN_VORBELEGT) {
      const gegen = kontoId.get(v.gegenkonto) as { id: number } | undefined;
      const finanz = kontoId.get(v.finanzkonto) as { id: number } | undefined;
      const schluessel = schluesselId.get(v.steuerschluessel) as { id: number } | undefined;
      if (!gegen || !finanz || !schluessel) throw new Error(`Vorlage ${v.name}: Konto oder Steuerschlüssel fehlt`);
      vorlageInsert.run(v.name, v.textMuster, gegen.id, finanz.id, v.richtung, schluessel.id, v.importRegex);
    }
    merkeVorlagenVorbelegt.run();
  })();
}
