import { anzeigeFirma, formatEuro } from '@buchhaltung/shared';
import PdfPrinter from 'pdfmake';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { datumDe } from './csv';
import type { Auswertung, Spalte, Tabelle, TabellenZeile, Zelle } from './tabellen';

/** Standardschriften von PDFKit; WinAnsi deckt Umlaute, ß und € ab, Schriftdateien sind nicht nötig. */
const drucker = new PdfPrinter({
  Helvetica: { normal: 'Helvetica', bold: 'Helvetica-Bold', italics: 'Helvetica-Oblique', bolditalics: 'Helvetica-BoldOblique' },
});

/** Ersatz für häufige Zeichen außerhalb von WinAnsi. */
const ERSATZ: Record<string, string> = { '−': '-', '≠': '<>', '→': '->' };
/** Zeichen von WinAnsi (Windows-1252) oberhalb von Latin-1 beziehungsweise im Bereich 0x80-0x9F. */
const WINANSI_ZUSATZ = new Set([...'€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ']);

/**
 * Macht einen Text für die Standardschriften (WinAnsi) darstellbar: „−“, „≠“ und „→“ werden zu „-“, „<>“ und „->“,
 * alle übrigen Zeichen außerhalb von Latin-1 und den WinAnsi-Zusatzzeichen zu „?“. Zeilenumbruch und Tab bleiben.
 */
export function winAnsiText(text: string): string {
  let aus = '';
  for (const c of text) {
    const code = c.codePointAt(0)!;
    if (c === '\n' || c === '\r' || c === '\t') aus += c;
    else if (code >= 0x20 && code <= 0x7e) aus += c;
    else if (code >= 0xa0 && code <= 0xff) aus += c;
    else if (WINANSI_ZUSATZ.has(c)) aus += c;
    else aus += ERSATZ[c] ?? '?';
  }
  return aus;
}

function zellText(z: Zelle, s: Spalte): string {
  if (z === null) return '';
  if (typeof z === 'number') return s.art === 'betrag' ? formatEuro(z) : String(z);
  return winAnsiText(s.art === 'datum' ? datumDe(z) : z);
}

function zeileZuZellen(z: TabellenZeile, spalten: Spalte[]): TableCell[] {
  return spalten.map((s, i) => ({
    text: zellText(z.zellen[i] ?? null, s),
    alignment: s.art === 'betrag' ? 'right' : 'left',
    bold: z.stil === 'posten' || z.stil === 'summe',
    margin: z.stil === 'konto' && i === 0 ? [10, 0, 0, 0] : [0, 0, 0, 0],
  }));
}

function tabelleZuInhalt(t: Tabelle): Content[] {
  const breiten = t.spalten.map((s) => (s.art === 'betrag' ? 62 : s.art === 'datum' ? 48 : '*'));
  const kopf: TableCell[] = t.spalten.map((s) => ({ text: winAnsiText(s.titel), bold: true, alignment: s.art === 'betrag' ? 'right' : 'left', fillColor: '#eeeeee' }));
  const inhalt: Content[] = [
    ...(t.vortext ? [{ text: winAnsiText(t.vortext), margin: [0, 0, 0, 6] as [number, number, number, number] }] : []),
    { text: winAnsiText(t.titel), style: 'tabellenTitel' },
    { table: { headerRows: 1, widths: breiten, body: [kopf, ...(t.zeilen.length > 0 ? t.zeilen.map((z) => zeileZuZellen(z, t.spalten)) : [t.spalten.map((_, i) => ({ text: i === 0 ? 'Keine Einträge' : '' }))])] }, layout: 'lightHorizontalLines' },
  ];
  if (t.hinweis) inhalt.push({ text: winAnsiText(t.hinweis), margin: [0, 8, 0, 0], italics: true });
  return inhalt;
}

/** Erzeugt ein A4-PDF (Querformat für breite Tabellen) mit Kopf, Fuß und Seitenzahl. */
export function pdfAusAuswertung(a: Auswertung, firma: string, erstellt: Date): Promise<Buffer> {
  const titelFirma = anzeigeFirma(firma);
  const erstelltText = erstellt.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });
  const doc: TDocumentDefinitions = {
    pageSize: 'A4',
    pageOrientation: a.querformat ? 'landscape' : 'portrait',
    pageMargins: [40, 55, 40, 45],
    info: { title: a.titel, author: titelFirma, creator: 'Buchhaltung' },
    defaultStyle: { font: 'Helvetica', fontSize: 8 },
    header: { text: winAnsiText(`${titelFirma} · ${a.titel}`), margin: [40, 22, 40, 0], fontSize: 10, bold: true },
    footer: (seite: number, gesamt: number) => ({
      columns: [{ text: `Erstellt am ${erstelltText}` }, { text: `Seite ${seite} von ${gesamt}`, alignment: 'right' }],
      margin: [40, 15, 40, 0],
      fontSize: 7,
    }),
    content: a.tabellen.flatMap(tabelleZuInhalt),
    styles: { tabellenTitel: { fontSize: 11, bold: true, margin: [0, 6, 0, 4] } },
  };
  const pdf = drucker.createPdfKitDocument(doc);
  return new Promise((resolve, reject) => {
    const teile: Buffer[] = [];
    pdf.on('data', (c: Buffer) => teile.push(c));
    pdf.on('end', () => resolve(Buffer.concat(teile)));
    pdf.on('error', reject);
    pdf.end();
  });
}
