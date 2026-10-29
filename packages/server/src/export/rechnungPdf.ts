import { einheitName, formatEuro, ibanGruppiert, type Cent, type Rechnungsdaten } from '@buchhaltung/shared';
import { createRequire } from 'node:module';
import PdfPrinter from 'pdfmake';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { datumDe } from './csv';
import { betteFacturXEin } from './facturx';

// Roboto liegt pdfmake bei; PDF/A verlangt eingebettete Schriften, die Standardschrift Helvetica wäre nicht eingebettet.
const require = createRequire(import.meta.url);
const vfs = require('pdfmake/build/vfs_fonts.js') as Record<string, string>;
const schrift = (name: string) => Buffer.from(vfs[name]!, 'base64');
const drucker = new PdfPrinter({
  Roboto: { normal: schrift('Roboto-Regular.ttf'), bold: schrift('Roboto-Medium.ttf'), italics: schrift('Roboto-Italic.ttf'), bolditalics: schrift('Roboto-MediumItalic.ttf') },
});

const MM = 72 / 25.4;
const TITEL = { rechnung: 'Rechnung', korrektur: 'Rechnungskorrektur', storno: 'Stornorechnung' } as const;
const MAHNTITEL = { 1: 'Zahlungserinnerung', 2: 'Mahnung', 3: 'Letzte Mahnung' } as const;

export interface PdfOptionen {
  erstellt: Date;
  logo?: { daten: Buffer; mime: string } | null;
  entwurf?: boolean;
  sichtkopie?: boolean;
  /** CII-XML; wird als factur-x.xml eingebettet. */
  xml?: string | null;
}

/** Die Teile des PDFKit-Dokuments, die pdfmake nicht typisiert. */
export interface PdfKitDok {
  on(ereignis: 'data', f: (c: Buffer) => void): void;
  on(ereignis: 'end', f: () => void): void;
  on(ereignis: 'error', f: (e: Error) => void): void;
  end(): void;
  file(src: Buffer, optionen: { name: string; type: string; description: string; relationship: string; creationDate: Date; modifiedDate: Date }): unknown;
  appendXML(xml: string, newline?: boolean): void;
}

const menge = (milli: number) => (milli / 1000).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const leistung = (d: Rechnungsdaten) => (d.leistungBis && d.leistungBis !== d.leistungVon ? `${datumDe(d.leistungVon)} – ${datumDe(d.leistungBis)}` : datumDe(d.leistungVon));
const zeilen = (...t: (string | false | null | undefined)[]) => t.filter((x): x is string => typeof x === 'string' && x !== '').join('\n');

function fusszeile(d: Rechnungsdaten, seite: number, gesamt: number): Content {
  const a = d.absender;
  return {
    margin: [20 * MM, 8, 20 * MM, 0],
    fontSize: 6.5,
    color: '#444444',
    stack: [
      {
        columns: [
          { text: zeilen(a.firma, `${a.strasse} ${a.hausnummer}`, `${a.plz} ${a.ort}`, `Sitz: ${a.ort}`) },
          { text: zeilen(a.registergericht, a.handelsregisternummer, `Geschäftsführer: ${a.geschaeftsfuehrer}`) },
          { text: zeilen(a.steuernummer && `Steuernummer: ${a.steuernummer}`, a.ustId && `USt-IdNr.: ${a.ustId}`, a.telefon && `Telefon: ${a.telefon}`, a.email && `E-Mail: ${a.email}`) },
          { text: zeilen(a.bank, `IBAN: ${ibanGruppiert(a.iban)}`, a.bic && `BIC: ${a.bic}`) },
        ],
        columnGap: 8,
      },
      { text: `Seite ${seite} von ${gesamt}`, alignment: 'right', margin: [0, 4, 0, 0] },
    ],
  };
}

/** Briefkopf nach DIN 5008 Form B: Rücksendeangabe und Anschrift links, Infoblock rechts. */
function briefkopf(d: Rechnungsdaten, o: PdfOptionen, info: [string, string][]): Content[] {
  const a = d.absender;
  const k = d.kunde;
  const inhalt: Content[] = [
    { text: `${a.firma} | ${a.strasse} ${a.hausnummer} | ${a.plz} ${a.ort}`, fontSize: 7, absolutePosition: { x: 20 * MM, y: 50 * MM } },
    { text: zeilen(k.name, k.zusatz, k.ansprechpartner, `${k.strasse} ${k.hausnummer}`.trim(), `${k.plz} ${k.ort}`.trim()), fontSize: 10, absolutePosition: { x: 20 * MM, y: 56 * MM } },
    {
      absolutePosition: { x: 125 * MM, y: 50 * MM },
      table: { widths: [70, 100], body: info.map(([l, w]) => [{ text: l, fontSize: 8, color: '#555555' }, { text: w, fontSize: 8 }]) },
      layout: 'noBorders',
    },
  ];
  if (o.logo) inhalt.unshift({ image: `data:${o.logo.mime};base64,${o.logo.daten.toString('base64')}`, fit: [150, 60], absolutePosition: { x: 595.28 - 20 * MM - 150, y: 15 * MM } });
  return inhalt;
}

function positionsTabelle(d: Rechnungsdaten): Content {
  const preis = (p: Rechnungsdaten['positionen'][number]) => (d.preisart === 'brutto' ? p.preisCent : p.nettoPreisCent);
  const gesamt = (p: Rechnungsdaten['positionen'][number]) => (d.preisart === 'brutto' ? (p.bruttoEingabeCent ?? p.nettoCent) : p.nettoCent);
  const kopf: TableCell[] = ['Pos.', 'Beschreibung', 'Menge', 'Einheit', 'USt.', d.preisart === 'brutto' ? 'Einzelpreis brutto' : 'Einzelpreis', 'Gesamt'].map((t, i) => ({ text: t, bold: true, alignment: i >= 2 && i !== 3 ? 'right' : 'left' }));
  return {
    table: {
      headerRows: 1,
      widths: [24, '*', 42, 44, 28, 62, 62],
      body: [
        kopf,
        ...d.positionen.map((p): TableCell[] => [
          `${p.pos}.`, p.text, { text: menge(p.mengeMilli), alignment: 'right' }, einheitName(p.einheit), { text: `${p.steuersatz} %`, alignment: 'right' },
          { text: formatEuro(preis(p)), alignment: 'right' }, { text: formatEuro(gesamt(p)), alignment: 'right' },
        ]),
      ],
    },
    layout: 'lightHorizontalLines',
    fontSize: 9,
  };
}

function summen(d: Rechnungsdaten): Content {
  const body: TableCell[][] = [['Netto', { text: formatEuro(d.nettoCent), alignment: 'right' }]];
  for (const s of d.steuer) {
    body.push(s.satz === 0 ? [{ text: s.befreiungsgrund, colSpan: 2, fontSize: 8 }, ''] : [`zzgl. ${s.satz} % USt. auf ${formatEuro(s.nettoCent)}`, { text: formatEuro(s.steuerCent), alignment: 'right' }]);
  }
  body.push([{ text: 'Gesamt', bold: true }, { text: formatEuro(d.bruttoCent), alignment: 'right', bold: true }]);
  return { columns: [{ width: '*', text: '' }, { width: 220, table: { widths: ['*', 70], body }, layout: 'noBorders', fontSize: 9 }], margin: [0, 8, 0, 8] };
}

function dokument(d: Rechnungsdaten, o: PdfOptionen, titel: string, info: [string, string][], inhalt: Content[]): TDocumentDefinitions {
  return {
    pageSize: 'A4',
    pageMargins: [20 * MM, 20 * MM, 20 * MM, 32 * MM],
    info: { title: `${titel} ${d.nummer}`, author: d.absender.firma, subject: titel, creator: 'Buchhaltung', creationDate: o.erstellt, modDate: o.erstellt },
    defaultStyle: { font: 'Roboto', fontSize: 9.5, lineHeight: 1.15 },
    footer: (seite: number, gesamt: number) => fusszeile(d, seite, gesamt),
    ...(o.entwurf ? { watermark: { text: 'ENTWURF', opacity: 0.12, bold: true } } : {}),
    content: [
      ...briefkopf(d, o, info),
      { text: '', margin: [0, 85 * MM, 0, 0] },
      ...(o.sichtkopie ? [{ text: 'Sichtkopie – maßgeblich ist die XRechnung-Datei', bold: true, color: '#aa0000', margin: [0, 0, 0, 6] } as Content] : []),
      { text: titel, fontSize: 15, bold: true },
      ...(d.betreff ? [{ text: d.betreff, fontSize: 10.5, margin: [0, 2, 0, 10] } as Content] : [{ text: '', margin: [0, 0, 0, 10] } as Content]),
      ...inhalt,
    ],
    // Von pdfmake an PDFKit durchgereicht (siehe printer.js); in @types/pdfmake nicht enthalten.
    ...({ version: '1.7', subset: 'PDF/A-3b' } as object),
  } as TDocumentDefinitions;
}

function zuPuffer(doc: PdfKitDok): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const teile: Buffer[] = [];
    doc.on('data', (c: Buffer) => teile.push(c));
    doc.on('end', () => resolve(Buffer.concat(teile)));
    doc.on('error', reject);
    doc.end();
  });
}

export function rechnungPdf(d: Rechnungsdaten, o: PdfOptionen): Promise<Buffer> {
  const titel = d.art === 'rechnung' ? TITEL.rechnung : `${TITEL[d.art]} zu ${d.bezugNummer}`;
  const info: [string, string][] = [
    ['Rechnungsnummer', o.entwurf ? '(wird vergeben)' : d.nummer],
    ['Kundennummer', d.kunde.nummer],
    ['Datum', datumDe(d.rechnungsdatum)],
    [d.leistungBis && d.leistungBis !== d.leistungVon ? 'Leistungszeitraum' : 'Leistungsdatum', leistung(d)],
    ...(d.art === 'rechnung' ? [['Fällig am', datumDe(d.faelligAm)] as [string, string]] : []),
    ...(d.kaeuferreferenz ? [['Ihre Referenz', d.kaeuferreferenz] as [string, string]] : []),
    ...(d.bezugNummer && d.bezugDatum ? [['zur Rechnung', `${d.bezugNummer} vom ${datumDe(d.bezugDatum)}`] as [string, string]] : []),
  ];
  const inhalt: Content[] = [
    ...(d.kopftext ? [{ text: d.kopftext, margin: [0, 0, 0, 8] } as Content] : []),
    positionsTabelle(d),
    summen(d),
    ...(d.zahlungstext ? [{ text: d.zahlungstext, margin: [0, 4, 0, 4] } as Content] : []),
    ...(d.fusstext ? [{ text: d.fusstext, fontSize: 8.5, margin: [0, 4, 0, 0] } as Content] : []),
  ];
  const doc = drucker.createPdfKitDocument(dokument(d, o, titel, info, inhalt)) as unknown as PdfKitDok;
  if (o.xml) betteFacturXEin(doc, o.xml, o.erstellt);
  return zuPuffer(doc);
}

export function mahnungPdf(d: Rechnungsdaten, m: { stufe: 1 | 2 | 3; datum: string; frist: string; offenCent: Cent; text: string }, o: PdfOptionen): Promise<Buffer> {
  const info: [string, string][] = [['Kundennummer', d.kunde.nummer], ['Datum', datumDe(m.datum)], ['Rechnung', d.nummer]];
  const inhalt: Content[] = [
    { text: 'Sehr geehrte Damen und Herren,', margin: [0, 0, 0, 6] },
    { text: m.text, margin: [0, 0, 0, 10] },
    {
      table: {
        widths: ['*', 70, 70, 80, 80],
        body: [
          [{ text: 'Rechnung', bold: true }, { text: 'Datum', bold: true }, { text: 'Fällig am', bold: true }, { text: 'Betrag', bold: true, alignment: 'right' }, { text: 'Offen', bold: true, alignment: 'right' }],
          [d.nummer, datumDe(d.rechnungsdatum), datumDe(d.faelligAm), { text: formatEuro(d.bruttoCent), alignment: 'right' }, { text: formatEuro(m.offenCent), alignment: 'right' }],
        ],
      },
      layout: 'lightHorizontalLines',
    },
    { text: `Bitte überweisen Sie ${formatEuro(m.offenCent)} bis zum ${datumDe(m.frist)} auf das unten genannte Konto (IBAN ${ibanGruppiert(d.absender.iban)}).`, margin: [0, 10, 0, 10] },
    { text: `Mit freundlichen Grüßen\n${d.absender.firma}` },
  ];
  const doc = drucker.createPdfKitDocument(dokument({ ...d, betreff: '' }, o, MAHNTITEL[m.stufe], info, inhalt)) as unknown as PdfKitDok;
  return zuPuffer(doc);
}
