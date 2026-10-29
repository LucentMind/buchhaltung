import { istAbschlussSchritt, type BelegInfo, type BelegMime } from '@buchhaltung/shared';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '../db/connect';
import { AbschlussbuchungFehler, AppFehler, NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import type { Geschaeftsjahre } from './geschaeftsjahre';
import { schreibeProtokoll } from './protokoll';

export const BELEG_MAX_BYTES = 20 * 1024 * 1024;
export const BELEG_ENDUNG: Record<BelegMime, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'application/xml': 'xml' };

/** Dateiname ohne Pfadtrenner, höchstens 200 Zeichen; leer → beleg.<endung>. */
export function belegDateiname(dateiname: string, mime: BelegMime): string {
  return dateiname.replace(/[\\/]/g, '_').slice(0, 200) || `beleg.${BELEG_ENDUNG[mime]}`;
}

/** Dateityp an der Signatur erkennen, nicht an Endung oder Content-Type des Browsers. */
export function erkenneMime(daten: Buffer): BelegMime | null {
  if (daten.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (daten.length >= 8 && daten.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (daten.length >= 3 && daten[0] === 0xff && daten[1] === 0xd8 && daten[2] === 0xff) return 'image/jpeg';
  const anfang = daten.subarray(0, 512).toString('utf8').replace(/^﻿/, '').trimStart();
  if (anfang.startsWith('<?xml') && /<(rsm:)?CrossIndustryInvoice[\s>]/.test(daten.subarray(0, 4096).toString('utf8'))) return 'application/xml';
  return null;
}

interface Row {
  buchung_id: number;
  sha256: string;
  dateiname_original: string;
  mime: BelegMime;
  groesse_bytes: number;
}
const mapRow = (r: Row): BelegInfo => ({ sha256: r.sha256, dateiname: r.dateiname_original, mime: r.mime, groesseBytes: r.groesse_bytes });

/** Belege gruppiert nach Buchung; mit `buchungIds` werden nur diese Buchungen abgefragt. */
export function belegeJeBuchung(db: Db, buchungIds?: number[]): Map<number, BelegInfo[]> {
  const rows = (
    buchungIds === undefined
      ? db.prepare('SELECT * FROM beleg ORDER BY id').all()
      : db.prepare('SELECT * FROM beleg WHERE buchung_id IN (SELECT value FROM json_each(?)) ORDER BY id').all(JSON.stringify(buchungIds))
  ) as Row[];
  const m = new Map<number, BelegInfo[]>();
  for (const r of rows) {
    const liste = m.get(r.buchung_id);
    if (liste) liste.push(mapRow(r));
    else m.set(r.buchung_id, [mapRow(r)]);
  }
  return m;
}

export class Belege {
  constructor(
    private readonly db: Db,
    private readonly jahre: Geschaeftsjahre,
    private readonly ordner: string | null,
  ) {}

  liste(buchungId: number): BelegInfo[] {
    return belegeJeBuchung(this.db, [buchungId]).get(buchungId) ?? [];
  }

  private belegOrdner(): string {
    if (!this.ordner) throw new AppFehler('KEIN_DATENORDNER', 'Kein Datenordner für Belege konfiguriert', 500);
    const pfad = join(this.ordner, 'belege');
    mkdirSync(pfad, { recursive: true });
    return pfad;
  }

  private buchungsJahr(buchungId: number): { jahr: number; geschaeftsjahrId: number; status: string; abschlussbuchung: boolean } {
    const r = this.db
      .prepare('SELECT g.jahr, g.id, g.status, b.herkunft, b.abschluss_schritt FROM buchung b JOIN geschaeftsjahr g ON g.id = b.geschaeftsjahr_id WHERE b.id = ?')
      .get(buchungId) as { jahr: number; id: number; status: string; herkunft: string; abschluss_schritt: string | null } | undefined;
    if (!r) throw new NichtGefundenFehler(`Buchung ${buchungId}`);
    return { jahr: r.jahr, geschaeftsjahrId: r.id, status: r.status, abschlussbuchung: r.herkunft === 'abschluss' || istAbschlussSchritt(r.abschluss_schritt) };
  }

  /** Prüft Größe und Typ und liefert Prüfsumme und Typ, ohne etwas zu schreiben. */
  pruefe(daten: Buffer): { sha256: string; mime: BelegMime } {
    if (daten.length === 0) throw new ValidierungsFehler('Datei ist leer');
    if (daten.length > BELEG_MAX_BYTES) throw new AppFehler('BELEG_GROESSE', 'Beleg ist größer als 20 MB', 400);
    const mime = erkenneMime(daten);
    if (!mime) throw new AppFehler('BELEG_TYP', 'Nur PDF, PNG, JPEG und E-Rechnungs-XML sind als Beleg erlaubt', 400);
    return { sha256: createHash('sha256').update(daten).digest('hex'), mime };
  }

  pfad(sha256: string, mime: BelegMime): string {
    return join(this.belegOrdner(), `${sha256}.${BELEG_ENDUNG[mime]}`);
  }

  /** Legt die Datei unter belege/<sha256>.<ext> ab, falls sie dort noch nicht liegt. */
  ablegen(daten: Buffer): { sha256: string; mime: BelegMime } {
    const d = this.pruefe(daten);
    const pfad = this.pfad(d.sha256, d.mime);
    if (!existsSync(pfad)) {
      // Atomar ablegen: erst unter temporärem Namen schreiben, dann umbenennen.
      const temp = `${pfad}.tmp-${randomBytes(6).toString('hex')}`;
      try {
        writeFileSync(temp, daten);
        renameSync(temp, pfad);
      } catch (e) {
        rmSync(temp, { force: true });
        throw e;
      }
    }
    return d;
  }

  /**
   * Hängt eine Datei an. Auch in gesperrten Jahren erlaubt (ändert keine Zahlen); dort wird protokolliert.
   * An Abschlussbuchungen nicht: der Abschlussablauf löscht und erzeugt sie neu, der Beleg ginge still verloren.
   */
  anhaengen(buchungId: number, dateiname: string, daten: Buffer, begruendung?: string): BelegInfo[] {
    if (this.buchungsJahr(buchungId).abschlussbuchung) throw new AbschlussbuchungFehler();
    const { sha256, mime } = this.ablegen(daten);
    return this.verknuepfen(buchungId, { sha256, mime, groesseBytes: daten.length, dateiname }, begruendung);
  }

  /** Verknüpft eine bereits abgelegte Datei mit einer Buchung; Regeln wie beim Anhängen. */
  verknuepfen(buchungId: number, datei: { sha256: string; mime: BelegMime; groesseBytes: number; dateiname: string }, begruendung?: string): BelegInfo[] {
    const gj = this.buchungsJahr(buchungId);
    if (gj.abschlussbuchung) throw new AbschlussbuchungFehler();
    if (this.db.prepare('SELECT 1 FROM beleg WHERE buchung_id = ? AND sha256 = ?').get(buchungId, datei.sha256)) {
      throw new ValidierungsFehler('Dieser Beleg hängt bereits an der Buchung');
    }
    const vorher = this.liste(buchungId);
    const name = belegDateiname(datei.dateiname, datei.mime);
    try {
      this.db.transaction(() => {
        this.db.prepare('INSERT INTO beleg (buchung_id, sha256, dateiname_original, mime, groesse_bytes) VALUES (?, ?, ?, ?, ?)').run(buchungId, datei.sha256, name, datei.mime, datei.groesseBytes);
        if (gj.status !== 'offen' || begruendung) {
          schreibeProtokoll(this.db, { geschaeftsjahrId: gj.geschaeftsjahrId, buchungId, aktion: 'geaendert', vorher: { belege: vorher }, nachher: { belege: this.liste(buchungId) }, begruendung: begruendung ?? 'Beleg angehängt' });
        }
      })();
    } catch (e) {
      // Gleichzeitiger Doppelanhang: die UNIQUE-Bedingung (buchung_id, sha256) greift trotz Vorabprüfung.
      if ((e as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') throw new ValidierungsFehler('Dieser Beleg hängt bereits an der Buchung');
      throw e;
    }
    return this.liste(buchungId);
  }

  /** Entfernt die Verknüpfung; in gesperrten Jahren nur nach Entsperren. Die Datei wird gelöscht, wenn keine Buchung sie mehr nutzt. */
  entfernen(buchungId: number, sha256: string, begruendung?: string): BelegInfo[] {
    const gj = this.buchungsJahr(buchungId);
    const status = this.jahre.pruefeSchreibzugriff(gj.jahr).status;
    const vorher = this.liste(buchungId);
    if (!vorher.some((b) => b.sha256 === sha256)) throw new NichtGefundenFehler(`Beleg ${sha256}`);
    if (this.db.prepare('SELECT 1 FROM rechnung WHERE buchung_id = ? AND (datei_sha256 = ? OR sichtkopie_sha256 = ?)').get(buchungId, sha256, sha256)) {
      throw new AppFehler('RECHNUNGSDATEI', 'Die Datei gehört zu einer festgeschriebenen Rechnung und bleibt an der Buchung', 409);
    }
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM beleg WHERE buchung_id = ? AND sha256 = ?').run(buchungId, sha256);
      if (status !== 'offen' || begruendung) {
        schreibeProtokoll(this.db, { geschaeftsjahrId: gj.geschaeftsjahrId, buchungId, aktion: 'geaendert', vorher: { belege: vorher }, nachher: { belege: this.liste(buchungId) }, begruendung: begruendung ?? 'Beleg entfernt' });
      }
    })();
    this.verwaisteLoeschen();
    return this.liste(buchungId);
  }

  datei(sha256: string): { pfad: string; mime: BelegMime; dateiname: string } {
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new NichtGefundenFehler(`Beleg ${sha256}`);
    const r = (this.db.prepare('SELECT mime, dateiname_original AS dateiname FROM beleg WHERE sha256 = ? ORDER BY id LIMIT 1').get(sha256)
      ?? this.db.prepare('SELECT mime, dateiname FROM beleg_eingang WHERE sha256 = ?').get(sha256)) as { mime: BelegMime; dateiname: string } | undefined;
    if (!r) throw new NichtGefundenFehler(`Beleg ${sha256}`);
    const pfad = this.pfad(sha256, r.mime);
    if (!existsSync(pfad)) throw new NichtGefundenFehler(`Belegdatei ${sha256}`);
    return { pfad, mime: r.mime, dateiname: r.dateiname };
  }

  /** Löscht Dateien im Belegordner, auf die keine Buchung mehr verweist. Liefert die Anzahl gelöschter Dateien. */
  verwaisteLoeschen(): number {
    if (!this.ordner) return 0;
    const pfad = join(this.ordner, 'belege');
    if (!existsSync(pfad)) return 0;
    // Wartende Belege im Eingang verweisen ebenfalls auf ihre Datei.
    const benutzt = new Set((this.db.prepare('SELECT sha256 FROM beleg UNION SELECT sha256 FROM beleg_eingang').all() as { sha256: string }[]).map((r) => r.sha256));
    let n = 0;
    for (const datei of readdirSync(pfad)) {
      const m = /^([0-9a-f]{64})\.(pdf|png|jpg|xml)$/.exec(datei);
      if (m && !benutzt.has(m[1]!)) {
        rmSync(join(pfad, datei), { force: true });
        n++;
      }
    }
    return n;
  }
}
