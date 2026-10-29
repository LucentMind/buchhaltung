import type { RevisionsStatus } from '@buchhaltung/shared';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Dienste } from '../app';
import { ebilanzDaten } from '../dienste/ebilanz';
import { ausfuellhilfe } from '../dienste/elster';
import { leseStammdaten } from '../dienste/stammdaten';
import { AppFehler } from '../fehler';
import { pdfAusAuswertung } from './pdf';
import { elsterAuswertung } from './tabellen';
import { xbrlInstanz } from './xbrl';

export interface UebertragungsErgebnis {
  /** Erzeugte Dateinamen im Exportordner. */
  dateien: string[];
}

/** Stufe 1: Dateien für eBilanz-Online und Mein ELSTER. Eine spätere ERiC-Übertragung implementiert dasselbe Interface. */
export interface Uebertragung {
  ebilanz(jahr: number, revisionStatus?: RevisionsStatus): Promise<UebertragungsErgebnis>;
  steuererklaerung(art: 'ust' | 'kst' | 'gewst', jahr: number): Promise<UebertragungsErgebnis>;
}

/** Exportordner `<datenOrdner>/exports`, wird bei Bedarf angelegt. */
export function exportOrdner(dienste: Dienste): string {
  if (!dienste.datenOrdner) throw new AppFehler('KEIN_DATENORDNER', 'Kein Datenordner für Exporte konfiguriert', 500);
  const ordner = join(dienste.datenOrdner, 'exports');
  mkdirSync(ordner, { recursive: true });
  return ordner;
}

export class DateiExport implements Uebertragung {
  constructor(
    private readonly dienste: Dienste,
    private readonly jetzt: () => Date = () => new Date(),
  ) {}

  async ebilanz(jahr: number, revisionStatus: RevisionsStatus = 'E'): Promise<UebertragungsErgebnis> {
    const zeit = this.jetzt();
    const daten = ebilanzDaten(this.dienste.db, this.dienste.jahre, jahr, zeit, revisionStatus);
    const ordner = exportOrdner(this.dienste);
    const name = `ebilanz-${jahr}.xbrl`;
    writeFileSync(join(ordner, name), xbrlInstanz(daten), 'utf8');
    this.dienste.db.prepare('UPDATE geschaeftsjahr SET ebilanz_exportiert_am = ? WHERE jahr = ?').run(zeit.toISOString(), jahr);
    return { dateien: [name] };
  }

  async steuererklaerung(art: 'ust' | 'kst' | 'gewst', jahr: number): Promise<UebertragungsErgebnis> {
    const ordner = exportOrdner(this.dienste);
    const a = elsterAuswertung(ausfuellhilfe(this.dienste, art, jahr));
    const pdf = await pdfAusAuswertung(a, leseStammdaten(this.dienste.db).firma, this.jetzt());
    const name = `${a.dateiname}.pdf`;
    writeFileSync(join(ordner, name), pdf);
    return { dateien: [name] };
  }
}
