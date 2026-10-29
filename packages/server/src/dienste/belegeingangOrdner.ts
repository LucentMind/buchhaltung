import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, type Stats } from 'node:fs';
import { join } from 'node:path';
import { AppFehler } from '../fehler';
import { BELEG_MAX_BYTES } from './belege';
import type { Belegeingang } from './belegeingang';

export const INTERVALL_MS = 5 * 60_000;
/** Mindestalter einer Datei; ein Scanner, der noch schreibt, wird nicht unterbrochen. */
const MIN_ALTER_MS = 10_000;
/** Beim Serverstart gilt eine Datei ab diesem Alter als fertig, ohne zweiten Durchlauf. */
const MIN_ALTER_START_MS = 60_000;
const UEBERSPRINGEN = /^\.|\.(tmp|part|crdownload)$/i;
const ABGELEHNT = 'abgelehnt';

/** Übernimmt Dateien aus data/eingang/ in den Belegeingang; Unterordner werden nicht gelesen. */
export class Eingangsordner {
  /** Größe beim letzten Durchlauf je Dateiname. */
  private readonly groessen = new Map<string, number>();

  constructor(
    private readonly ordner: string,
    private readonly eingang: Belegeingang,
    private readonly jetzt: () => number,
    /** true während einer Wiederherstellung: dann nichts übernehmen. */
    private readonly pausiert: () => boolean = () => false,
    /** Nach jeder aufgenommenen Datei (für die Datensicherung). */
    private readonly nachAenderung?: () => void,
  ) {}

  async durchlauf(beimStart = false): Promise<{ uebernommen: number; doppelt: number; abgelehnt: number }> {
    const zahl = { uebernommen: 0, doppelt: 0, abgelehnt: 0 };
    if (this.pausiert()) return zahl;
    mkdirSync(this.ordner, { recursive: true });
    for (const e of readdirSync(this.ordner, { withFileTypes: true })) {
      // Die Wiederherstellung kann mitten im Durchlauf beginnen: je Datei neu prüfen.
      if (this.pausiert()) break;
      if (!e.isFile() || UEBERSPRINGEN.test(e.name)) continue;
      try {
        if ((await this.verarbeite(e.name, beimStart, zahl)) === 'pause') break;
      } catch {
        // Eine gesperrte oder nicht ablehnbare Datei bleibt liegen und hält die übrigen nicht auf; der nächste Durchlauf versucht es erneut.
      }
    }
    return zahl;
  }

  private async verarbeite(name: string, beimStart: boolean, zahl: { uebernommen: number; doppelt: number; abgelehnt: number }): Promise<'weiter' | 'pause'> {
    const pfad = join(this.ordner, name);
    let st: Stats;
    try {
      st = statSync(pfad);
    } catch {
      return 'weiter';
    }
    const alter = this.jetzt() - st.mtimeMs;
    const vorher = this.groessen.get(name);
    this.groessen.set(name, st.size);
    const stabil = alter >= MIN_ALTER_MS && (vorher === st.size || (beimStart && alter >= MIN_ALTER_START_MS));
    if (!stabil) return 'weiter';
    if (st.size > BELEG_MAX_BYTES) {
      this.ablehnen(pfad, name, 'Beleg ist größer als 20 MB');
      zahl.abgelehnt++;
      return 'weiter';
    }
    const daten = readFileSync(pfad); // gesperrt oder keine Rechte: wirft, nächster Durchlauf
    try {
      const r = await this.eingang.aufnehmen(name, daten, 'ordner');
      // Wurde währenddessen pausiert, kann die Aufnahme in der alten Datenbank liegen: die Quelle bleibt, der nächste Durchlauf prüft neu (neu oder Duplikat).
      if (this.pausiert()) return 'pause';
      if (r.art === 'aufgenommen') this.nachAenderung?.();
      rmSync(pfad, { force: true });
      this.groessen.delete(name);
      if (r.art === 'aufgenommen') zahl.uebernommen++;
      else zahl.doppelt++;
    } catch (err) {
      if (err instanceof AppFehler && err.status === 400) {
        this.ablehnen(pfad, name, err.message);
        zahl.abgelehnt++;
      }
      // Andere Fehler (Datenbank, Datei gesperrt): liegen lassen, der nächste Durchlauf versucht es erneut.
    }
    return 'weiter';
  }

  private ablehnen(pfad: string, name: string, grund: string): void {
    const ziel = join(this.ordner, ABGELEHNT);
    mkdirSync(ziel, { recursive: true });
    const neuerName = existsSync(join(ziel, name)) ? `${this.jetzt()}-${name}` : name;
    renameSync(pfad, join(ziel, neuerName));
    writeFileSync(join(ziel, `${neuerName}.txt`), `${grund}\n`, 'utf8');
    this.groessen.delete(name);
  }

  /** Erster Durchlauf sofort (mit Startregel), dann im Intervall; liefert eine Stopp-Funktion. */
  starte(intervallMs = INTERVALL_MS): () => void {
    let laeuft = false;
    const lauf = async (start: boolean) => {
      if (laeuft) return;
      laeuft = true;
      try {
        await this.durchlauf(start);
      } catch {
        // Ordner nicht lesbar: nächster Durchlauf
      } finally {
        laeuft = false;
      }
    };
    void lauf(true);
    const zeitgeber = setInterval(() => void lauf(false), intervallMs);
    zeitgeber.unref();
    return () => clearInterval(zeitgeber);
  }
}
