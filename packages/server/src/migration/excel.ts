import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { ValidierungsFehler } from '../fehler';

export interface RohZeile {
  /** Excel-Zeilennummer, 1-basiert, wie in der Tabellenkalkulation angezeigt. */
  zeile: number;
  betrag: string | number;
  /** Spalte „Konto“ im Archiv. */
  sollkonto: string;
  /** Spalte „G.Konto“ im Archiv. */
  habenkonto: string;
  belegnummer: string;
  datum: string | number;
  text: string;
  nettoNebenspalte: number | null;
  ustNebenspalte: number | null;
  /** Spalte M „Steuer“: Steuerschlüssel in Großbuchstaben, leer wenn nicht vorhanden. */
  steuer: string;
}

const SPALTE = { betrag: 2, habenkonto: 4, belegnummer: 5, datum: 6, sollkonto: 7, text: 9, netto: 10, ust: 11, steuer: 12 } as const;

const alsText = (v: unknown): string => (v === undefined || v === null ? '' : String(v).trim());
const alsZahlOderNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Liest das Buchungsarchiv (.xls) in Rohzeilen; wandelt noch nichts um. */
export function leseArchiv(quelle: string | Buffer): RohZeile[] {
  // readFile des ESM-Builds hat kein fs angebunden; deshalb selbst lesen.
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(typeof quelle === 'string' ? readFileSync(quelle) : quelle, { type: 'buffer' });
  } catch {
    throw new ValidierungsFehler('Datei ist keine lesbare Excel-Arbeitsmappe');
  }
  const name = wb.SheetNames[0];
  if (!name) throw new ValidierungsFehler('Arbeitsmappe enthält kein Tabellenblatt');
  const sheet = wb.Sheets[name]!;
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '', blankrows: true });
  const kopf = rows.findIndex((r) => alsText(r[SPALTE.betrag]) === 'Soll' && alsText(r[SPALTE.text]) === 'Text');
  if (kopf < 0) throw new ValidierungsFehler('Kopfzeile mit „Soll“ und „Text“ nicht gefunden');
  const ergebnis: RohZeile[] = [];
  for (let i = kopf + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const betrag = r[SPALTE.betrag];
    if (betrag === '' || betrag === undefined || betrag === null) continue;
    ergebnis.push({
      zeile: i + 1,
      betrag: typeof betrag === 'number' ? betrag : alsText(betrag),
      sollkonto: alsText(r[SPALTE.sollkonto]),
      habenkonto: alsText(r[SPALTE.habenkonto]),
      belegnummer: alsText(r[SPALTE.belegnummer]),
      datum: typeof r[SPALTE.datum] === 'number' ? (r[SPALTE.datum] as number) : alsText(r[SPALTE.datum]),
      text: alsText(r[SPALTE.text]),
      nettoNebenspalte: alsZahlOderNull(r[SPALTE.netto]),
      ustNebenspalte: alsZahlOderNull(r[SPALTE.ust]),
      steuer: alsText(r[SPALTE.steuer]).toUpperCase(),
    });
  }
  return ergebnis;
}
