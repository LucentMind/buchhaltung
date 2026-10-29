import { normalisiereNummer, type Cent } from '@buchhaltung/shared';
import type { Db } from '../../db/connect';
import { offenCent, RECHNUNG_SELECT, type RechnungRow } from './lesen';

export interface AbgleichPosten { rechnungId: number; kundeId: number; kundeName: string; nummer: string; offenCent: Cent; rechnungsdatum: string }
export interface RechnungsVorschlag { stufe: 'sicher' | 'wahrscheinlich'; kundeId: number; teile: { rechnungId: number; nummer: string; betragCent: Cent }[]; gruende: string[] }

const RECHTSFORMEN = new Set(['gmbh', 'mbh', 'ag', 'ug', 'kg', 'ohg', 'gbr', 'ek', 'co', 'se', 'haftungsbeschraenkt', 'und']);
const woerter = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !RECHTSFORMEN.has(w));

/** Alle prägenden Wörter des Kundennamens kommen im Text vor. */
export function namePasst(kunde: string, text: string): boolean {
  const k = woerter(kunde);
  const t = new Set(woerter(text));
  return k.length > 0 && k.every((w) => t.has(w));
}

/** Position der Nummer im normalisierten Text; keine Treffer mitten in einer längeren Nummer. */
function fundstelle(text: string, nummer: string): number {
  const n = normalisiereNummer(nummer);
  const davor = /^\d/.test(n) ? '(?<!\\d)' : '';
  const m = new RegExp(`${davor}${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`).exec(normalisiereNummer(text));
  return m ? m.index : -1;
}

function verteile(betrag: Cent, posten: AbgleichPosten[]): RechnungsVorschlag['teile'] {
  let rest = betrag;
  const teile: RechnungsVorschlag['teile'] = [];
  for (const p of posten) {
    if (rest <= 0) break;
    const t = Math.min(rest, p.offenCent);
    teile.push({ rechnungId: p.rechnungId, nummer: p.nummer, betragCent: t });
    rest -= t;
  }
  return teile;
}

export function gleicheAb(z: { betragCent: Cent; text: string; gegenpartei: string }, posten: AbgleichPosten[]): RechnungsVorschlag | null {
  if (z.betragCent <= 0) return null;
  const offene = posten.filter((p) => p.offenCent > 0);
  const genannt = offene.map((p) => ({ p, i: fundstelle(z.text, p.nummer) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i).map((x) => x.p);
  if (genannt.length > 0) {
    const kunde = genannt[0]!.kundeId;
    const eigene = genannt.filter((p) => p.kundeId === kunde);
    const summe = eigene.reduce((s, p) => s + p.offenCent, 0);
    const name = namePasst(eigene[0]!.kundeName, `${z.gegenpartei} ${z.text}`);
    const mehrereKunden = genannt.some((p) => p.kundeId !== kunde);
    const gruende = ['Rechnungsnummer im Verwendungszweck', ...(summe === z.betragCent ? ['Betrag gleich'] : []), ...(name ? ['Name passt'] : [])];
    if (summe === z.betragCent && !mehrereKunden) return { stufe: 'sicher', kundeId: kunde, teile: eigene.map((p) => ({ rechnungId: p.rechnungId, nummer: p.nummer, betragCent: p.offenCent })), gruende };
    if (name) return { stufe: 'wahrscheinlich', kundeId: kunde, teile: verteile(z.betragCent, eigene), gruende };
    return null;
  }
  const gleich = offene.filter((p) => p.offenCent === z.betragCent && namePasst(p.kundeName, `${z.gegenpartei} ${z.text}`));
  if (gleich.length === 1) return { stufe: 'wahrscheinlich', kundeId: gleich[0]!.kundeId, teile: [{ rechnungId: gleich[0]!.rechnungId, nummer: gleich[0]!.nummer, betragCent: z.betragCent }], gruende: ['Betrag gleich', 'Name passt'] };
  return null;
}

export function abgleichPosten(db: Db): AbgleichPosten[] {
  const rows = db.prepare(`${RECHNUNG_SELECT} WHERE r.status = 'festgeschrieben' AND r.art IN ('rechnung', 'altposten') ORDER BY r.rechnungsdatum, r.id`).all() as RechnungRow[];
  return rows.map((r) => ({ rechnungId: r.id, kundeId: r.kunde_id, kundeName: r.kunde_name, nummer: r.nummer!, offenCent: offenCent(db, r), rechnungsdatum: r.rechnungsdatum })).filter((p) => p.offenCent > 0);
}
