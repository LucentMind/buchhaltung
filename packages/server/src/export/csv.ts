import type { Cent } from '@buchhaltung/shared';
import type { Auswertung, Spalte, Zelle } from './tabellen';

const BOM = '﻿';

export function euroCsv(cent: Cent): string {
  const vz = cent < 0 ? '-' : '';
  const abs = Math.abs(cent);
  return `${vz}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

export function datumDe(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

function zelle(z: Zelle, s: Spalte | undefined): string {
  if (z === null) return '';
  let text: string;
  if (typeof z === 'number') text = s?.art === 'betrag' ? euroCsv(z) : String(z);
  else text = s?.art === 'datum' ? datumDe(z) : z;
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV mit BOM, Semikolon und CRLF. Mehrere Tabellen gleicher Spalten werden mit vorangestellter Spalte „Abschnitt“ zusammengeführt. */
export function csvAusAuswertung(a: Auswertung): Buffer {
  const mehrere = a.tabellen.length > 1;
  const erste = a.tabellen[0];
  if (!erste) return Buffer.from(BOM, 'utf8');
  const spalten = erste.spalten;
  const kopf = [...(mehrere ? ['Abschnitt'] : []), ...spalten.map((s) => s.titel)].map((x) => zelle(x, undefined));
  const zeilen = [kopf.join(';')];
  for (const tab of a.tabellen) {
    for (const z of tab.zeilen) {
      zeilen.push([...(mehrere ? [zelle(tab.titel, undefined)] : []), ...z.zellen.map((x, i) => zelle(x, spalten[i]))].join(';'));
    }
  }
  return Buffer.from(`${BOM}${zeilen.join('\r\n')}\r\n`, 'utf8');
}
