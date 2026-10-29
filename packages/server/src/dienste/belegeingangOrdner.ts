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
  ) {}

  async durchlauf(beimStart = false): Promise<{ uebernommen: number; doppelt: number; abgelehnt: number }> {
    const zahl = { uebernommen: 0, doppelt: 0, abgelehnt: 0 };
    if (this.pausiert()) return zahl;
    mkdirSync(this.ordner, { recursive: true });
    for (const e of readdirSync(this.ordner, { withFileTypes: true })) {
      if (!e.isFile() || UEBERSPRINGEN.test(e.name)) continue;
      const pfad = join(this.ordner, e.name);
      let st: Stats;
      try {
        st = statSync(pfad);
      } catch {
        continue;
      }
      const alter = this.jetzt() - st.mtimeMs;
      const vorher = this.groessen.get(e.name);
      this.groessen.set(e.name, st.size);
      const stabil = alter >= MIN_ALTER_MS && (vorher === st.size || (beimStart && alter >= MIN_ALTER_START_MS));
      if (!stabil) continue;
      if (st.size > BELEG_MAX_BYTES) {
        this.ablehnen(pfad, e.name, 'Beleg ist größer als 20 MB');
        zahl.abgelehnt++;
        continue;
      }
      let daten: Buffer;
      try {
        daten = readFileSync(pfad);
      } catch {
        continue; // gesperrt oder keine Rechte: nächster Durchlauf
      }
      try {
        const r = await this.eingang.aufnehmen(e.name, daten, 'ordner');
        rmSync(pfad, { force: true });
        this.groessen.delete(e.name);
        if (r.art === 'aufgenommen') zahl.uebernommen++;
        else zahl.doppelt++;
      } catch (err) {
        if (err instanceof AppFehler && err.status === 400) {
          this.ablehnen(pfad, e.name, err.message);
          zahl.abgelehnt++;
        }
        // Andere Fehler (Datenbank, Datei gesperrt): liegen lassen, der nächste Durchlauf versucht es erneut.
      }
    }
    return zahl;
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
