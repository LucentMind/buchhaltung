import type { Geschaeftsjahr, GeschaeftsjahrStatus } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { JahrGesperrtFehler, NichtGefundenFehler, ValidierungsFehler } from '../fehler';
import { schreibeProtokoll } from './protokoll';

export const ENTSPERR_DAUER_MS = 60 * 60 * 1000;

interface Zeile {
  id: number;
  jahr: number;
  status: GeschaeftsjahrStatus;
  abgeschlossen_am: string | null;
  ebilanz_exportiert_am: string | null;
  taxonomie_version: string;
}

const mapZeile = (z: Zeile): Geschaeftsjahr => ({
  id: z.id,
  jahr: z.jahr,
  status: z.status,
  abgeschlossenAm: z.abgeschlossen_am,
  ebilanzExportiertAm: z.ebilanz_exportiert_am,
  taxonomieVersion: z.taxonomie_version,
});

/** Standard-Taxonomieversion je Wirtschaftsjahr; jährlich pflegen. */
export function standardTaxonomie(jahr: number): string {
  return jahr >= 2025 ? '6.9' : '6.8';
}

export class Geschaeftsjahre {
  /** jahr → Zeitpunkt des letzten Schreibzugriffs nach Entsperren (ms). */
  private readonly entsperrt = new Map<number, number>();

  constructor(
    private readonly db: Db,
    private readonly jetzt: () => number = Date.now,
  ) {}

  alle(): Geschaeftsjahr[] {
    return (this.db.prepare('SELECT * FROM geschaeftsjahr ORDER BY jahr').all() as Zeile[]).map(mapZeile);
  }

  hole(jahr: number): Geschaeftsjahr | undefined {
    const z = this.db.prepare('SELECT * FROM geschaeftsjahr WHERE jahr = ?').get(jahr) as Zeile | undefined;
    return z ? mapZeile(z) : undefined;
  }

  holeOderFehler(jahr: number): Geschaeftsjahr {
    const j = this.hole(jahr);
    if (!j) throw new NichtGefundenFehler(`Geschäftsjahr ${jahr}`);
    return j;
  }

  sicherstellen(jahr: number): Geschaeftsjahr {
    this.db.prepare('INSERT OR IGNORE INTO geschaeftsjahr (jahr, taxonomie_version) VALUES (?, ?)').run(jahr, standardTaxonomie(jahr));
    return this.holeOderFehler(jahr);
  }

  folgejahre(jahr: number): number[] {
    return this.alle()
      .filter((j) => j.jahr > jahr)
      .map((j) => j.jahr);
  }

  istGesperrt(jahr: number): boolean {
    const j = this.hole(jahr);
    if (!j || j.status === 'offen') return false;
    const letzterZugriff = this.entsperrt.get(jahr);
    return letzterZugriff === undefined || this.jetzt() - letzterZugriff >= ENTSPERR_DAUER_MS;
  }

  /** Legt das Jahr bei Bedarf an, wirft bei Sperre, verlängert sonst eine laufende Entsperrung. */
  pruefeSchreibzugriff(jahr: number): Geschaeftsjahr {
    const j = this.sicherstellen(jahr);
    if (this.istGesperrt(jahr)) {
      throw new JahrGesperrtFehler({
        jahr,
        abgeschlossenAm: j.abgeschlossenAm,
        ebilanzExportiertAm: j.ebilanzExportiertAm,
        folgejahre: this.folgejahre(jahr),
      });
    }
    if (j.status !== 'offen') this.entsperrt.set(jahr, this.jetzt());
    return j;
  }

  /** Hebt alle laufenden Entsperrungen auf, z. B. nach einem Import, der die Jahre neu aufgebaut hat. */
  alleEntsperrungenAufheben(): void {
    this.entsperrt.clear();
  }

  entsperren(jahr: number, begruendung: string, bestaetigung: number): Geschaeftsjahr {
    const j = this.holeOderFehler(jahr);
    if (j.status === 'offen') throw new ValidierungsFehler(`Geschäftsjahr ${jahr} ist nicht abgeschlossen`);
    if (bestaetigung !== jahr) throw new ValidierungsFehler('Bestätigung stimmt nicht mit der Jahreszahl überein');
    if (begruendung.trim().length < 5) throw new ValidierungsFehler('Begründung ist zu kurz');
    const now = new Date(this.jetzt()).toISOString();
    const folgejahre = this.folgejahre(jahr);
    this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE geschaeftsjahr SET status = 'geaendert_nach_abschluss', geaendert_am = ?
           WHERE jahr = ? OR (jahr > ? AND status = 'abgeschlossen')`,
        )
        .run(now, jahr, jahr);
      schreibeProtokoll(this.db, { geschaeftsjahrId: j.id, aktion: 'jahr_entsperrt', begruendung: begruendung.trim(), nachher: { folgejahre }, zeitpunkt: now });
    })();
    this.entsperrt.set(jahr, this.jetzt());
    return this.holeOderFehler(jahr);
  }

  abschliessen(jahr: number, aktion: 'jahr_abgeschlossen' | 'migriert' = 'jahr_abgeschlossen'): Geschaeftsjahr {
    const j = this.holeOderFehler(jahr);
    const now = new Date(this.jetzt()).toISOString();
    this.db.transaction(() => {
      this.db.prepare(`UPDATE geschaeftsjahr SET status = 'abgeschlossen', abgeschlossen_am = ?, geaendert_am = ? WHERE jahr = ?`).run(now, now, jahr);
      schreibeProtokoll(this.db, { geschaeftsjahrId: j.id, aktion, zeitpunkt: now });
    })();
    this.entsperrt.delete(jahr);
    return this.holeOderFehler(jahr);
  }
}
