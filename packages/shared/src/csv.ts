import { parseDatum } from './datum';
import type { Cent } from './geld';

export type Trennzeichen = ';' | ',' | '\t';
export type Datumsformat = 'TT.MM.JJJJ' | 'JJJJ-MM-TT';
export type Dezimaltrenner = ',' | '.';

const KANDIDATEN: Trennzeichen[] = [';', ',', '\t'];

function zaehleAusserhalbAnfuehrung(zeile: string, zeichen: string): number {
  let n = 0;
  let inAnfuehrung = false;
  for (const c of zeile) {
    if (c === '"') inAnfuehrung = !inAnfuehrung;
    else if (!inAnfuehrung && c === zeichen) n++;
  }
  return n;
}

/** Häufigstes Trennzeichen außerhalb von Anführungszeichen in den ersten 20 Zeilen; bei Gleichstand `;`. */
export function erkenneTrennzeichen(text: string): Trennzeichen {
  const zeilen = text.split(/\r?\n/).filter((z) => z.trim() !== '').slice(0, 20);
  let bestes: Trennzeichen = ';';
  let besteZahl = -1;
  for (const t of KANDIDATEN) {
    const n = zeilen.reduce((s, z) => s + zaehleAusserhalbAnfuehrung(z, t), 0);
    if (n > besteZahl) {
      besteZahl = n;
      bestes = t;
    }
  }
  return bestes;
}

/** CSV nach RFC 4180: Felder in Anführungszeichen dürfen Trennzeichen und Zeilenumbrüche enthalten, `""` ist ein Anführungszeichen. */
export function parseCsv(text: string, trennzeichen: Trennzeichen): string[][] {
  const s = text.startsWith('﻿') ? text.slice(1) : text;
  const zeilen: string[][] = [];
  let zeile: string[] = [];
  let feld = '';
  let inAnfuehrung = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (inAnfuehrung) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          feld += '"';
          i++;
        } else {
          inAnfuehrung = false;
        }
      } else {
        feld += c;
      }
      continue;
    }
    if (c === '"' && feld === '') {
      inAnfuehrung = true;
    } else if (c === trennzeichen) {
      zeile.push(feld);
      feld = '';
    } else if (c === '\n' || c === '\r') {
      zeile.push(feld);
      zeilen.push(zeile);
      zeile = [];
      feld = '';
      if (c === '\r' && s[i + 1] === '\n') i++;
    } else {
      feld += c;
    }
  }
  if (inAnfuehrung) throw new Error('Nicht geschlossenes Anführungszeichen');
  if (feld !== '' || zeile.length > 0) {
    zeile.push(feld);
    zeilen.push(zeile);
  }
  return zeilen.filter((z) => !(z.length === 1 && z[0]!.trim() === ''));
}

export function parseCsvBetrag(eingabe: string, dezimaltrenner: Dezimaltrenner): Cent {
  let s = eingabe.replace(/[\s€]/g, '').replace(/^EUR/i, '').replace(/EUR$/i, '');
  if (s === '') throw new Error('Leerer Betrag');
  const negativ = s.startsWith('-');
  if (s.startsWith('-') || s.startsWith('+')) s = s.slice(1);
  // Tausendergruppen müssen aus genau drei Ziffern bestehen, sonst ist der Dezimaltrenner falsch gewählt.
  const muster =
    dezimaltrenner === ','
      ? /^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/
      : /^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/;
  if (!muster.test(s)) throw new Error(`Ungültiger Betrag: ${eingabe}`);
  const normal = dezimaltrenner === ',' ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  // `+ 0` normalisiert -0 (z. B. bei „-0,00“) zu 0.
  const cent = Math.round(Number(normal) * 100) * (negativ ? -1 : 1) + 0;
  if (!Number.isSafeInteger(cent)) throw new Error(`Betrag zu groß: ${eingabe}`);
  return cent;
}

export function parseCsvDatum(eingabe: string, format: Datumsformat): string {
  const s = eingabe.trim();
  let kandidat: string;
  if (format === 'TT.MM.JJJJ') {
    const m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(s);
    if (!m) throw new Error(`Ungültiges Datum: ${eingabe}`);
    const jahr = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    kandidat = `${m[1]}.${m[2]}.${jahr}`;
  } else {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`Ungültiges Datum: ${eingabe}`);
    kandidat = s;
  }
  const e = parseDatum(kandidat);
  if (e.reparatur) throw new Error(`Ungültiges Datum: ${eingabe}`);
  return e.iso;
}
