import { formatEuro, type Cent, type OffenerPosten } from '@buchhaltung/shared';
import type { Db } from '../../db/connect';
import { datumDe, euroCsv } from '../../export/csv';
import { saldoBis } from '../salden';
import { offenCent, offenJeSatz, RECHNUNG_SELECT, tageZwischen, type RechnungRow } from './lesen';

export function offenePosten(db: Db, f: { stichtag: string; kundeId?: number; nurUeberfaellig?: boolean }): OffenerPosten[] {
  const rows = db
    .prepare(`${RECHNUNG_SELECT} WHERE r.status <> 'entwurf' AND r.rechnungsdatum <= ? AND (? IS NULL OR r.kunde_id = ?) ORDER BY r.rechnungsdatum, r.id`)
    .all(f.stichtag, f.kundeId ?? null, f.kundeId ?? null) as RechnungRow[];
  const posten: OffenerPosten[] = [];
  for (const r of rows) {
    const offen = offenCent(db, r, f.stichtag);
    if (offen === 0) continue;
    const mahnstufe = (db.prepare('SELECT COALESCE(MAX(stufe), 0) AS s FROM mahnung WHERE rechnung_id = ? AND datum <= ?').get(r.id, f.stichtag) as { s: number }).s;
    posten.push({
      rechnungId: r.id, kundeId: r.kunde_id, kundeName: r.kunde_name, nummer: r.nummer, rechnungsdatum: r.rechnungsdatum, faelligAm: r.faellig_am,
      bruttoCent: r.brutto_cent, offenCent: offen, mahnstufe, art: r.art,
      ueberfaelligTage: offen > 0 && r.faellig_am !== null && r.faellig_am < f.stichtag ? tageZwischen(r.faellig_am, f.stichtag) : 0,
    });
  }
  const guthaben = db
    .prepare(`SELECT z.kunde_id, k.name, SUM(z.betrag_cent) AS s FROM zahlung_zuordnung z JOIN kunde k ON k.id = z.kunde_id
              WHERE z.art = 'guthaben' AND z.datum <= ? AND (? IS NULL OR z.kunde_id = ?) GROUP BY z.kunde_id HAVING s <> 0 ORDER BY k.name`)
    .all(f.stichtag, f.kundeId ?? null, f.kundeId ?? null) as { kunde_id: number; name: string; s: number }[];
  for (const g of guthaben) posten.push({ rechnungId: null, kundeId: g.kunde_id, kundeName: g.name, nummer: null, rechnungsdatum: null, faelligAm: null, bruttoCent: 0, offenCent: g.s, ueberfaelligTage: 0, mahnstufe: 0, art: 'guthaben' });
  return f.nurUeberfaellig ? posten.filter((p) => p.ueberfaelligTage > 0) : posten;
}

export function ueberfaellige(db: Db, heute: string): { anzahl: number; summeCent: Cent } {
  const p = offenePosten(db, { stichtag: heute, nurUeberfaellig: true });
  return { anzahl: p.length, summeCent: p.reduce((s, x) => s + x.offenCent, 0) };
}

export function offenePostenCsv(posten: OffenerPosten[]): Buffer {
  const kopf = ['Nummer', 'Kunde', 'Datum', 'Fällig am', 'Betrag', 'Offen', 'Tage überfällig', 'Mahnstufe'];
  const feld = (s: string) => (/[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const zeilen = posten.map((p) => [p.nummer ?? 'Guthaben', p.kundeName, p.rechnungsdatum ? datumDe(p.rechnungsdatum) : '', p.faelligAm ? datumDe(p.faelligAm) : '', euroCsv(p.bruttoCent), euroCsv(p.offenCent), String(p.ueberfaelligTage), String(p.mahnstufe)].map(feld).join(';'));
  return Buffer.from(`﻿${[kopf.join(';'), ...zeilen].join('\r\n')}\r\n`, 'utf8');
}

/** Für pruefungen(): 1400 und 1766/1761 gegen die offenen Posten zum 31.12., Entwürfe, fehlende Rechnungsdateien. */
export function rechnungsPruefungen(db: Db, jahr: number): { code: string; grad: 'fehler' | 'hinweis'; text: string; buchungId?: number }[] {
  const stichtag = `${jahr}-12-31`;
  const befunde: { code: string; grad: 'fehler' | 'hinweis'; text: string; buchungId?: number }[] = [];
  const posten = offenePosten(db, { stichtag });
  const summe = posten.reduce((s, p) => s + p.offenCent, 0);
  const saldo = saldoBis(db, '1400', stichtag);
  if (saldo !== summe) befunde.push({ code: 'OFFENE_POSTEN_ABWEICHUNG', grad: 'hinweis', text: `Forderungen 1400 zum ${datumDe(stichtag)}: Saldo ${formatEuro(saldo)}, offene Posten ${formatEuro(summe)}` });
  const istRows = db.prepare(`${RECHNUNG_SELECT} WHERE r.status <> 'entwurf' AND r.versteuerung = 'ist' AND r.rechnungsdatum <= ?`).all(stichtag) as RechnungRow[];
  const offeneSteuer = istRows.reduce((s, r) => s + offenJeSatz(db, r, stichtag).reduce((x, a) => x + a.steuerCent, 0), 0);
  const nichtFaellig = -(saldoBis(db, '1766', stichtag) + saldoBis(db, '1761', stichtag));
  if (istRows.length > 0 && nichtFaellig !== offeneSteuer) befunde.push({ code: 'UST_NICHT_FAELLIG_ABWEICHUNG', grad: 'hinweis', text: `Umsatzsteuer nicht fällig (1766/1761) ${formatEuro(nichtFaellig)}, offene Steuer aus Rechnungen ${formatEuro(offeneSteuer)}` });
  const entwuerfe = (db.prepare(`SELECT COUNT(*) AS n FROM rechnung WHERE status = 'entwurf' AND substr(rechnungsdatum, 1, 4) = ?`).get(String(jahr)) as { n: number }).n;
  if (entwuerfe > 0) befunde.push({ code: 'RECHNUNG_ENTWURF', grad: 'hinweis', text: `${entwuerfe} Rechnungsentwürfe mit Datum im Jahr ${jahr}` });
  for (const r of db.prepare(`SELECT r.nummer, r.buchung_id FROM rechnung r WHERE r.status <> 'entwurf' AND r.art <> 'altposten' AND substr(r.rechnungsdatum, 1, 4) = ?
                              AND (r.datei_sha256 IS NULL OR NOT EXISTS (SELECT 1 FROM beleg b WHERE b.buchung_id = r.buchung_id AND b.sha256 = r.datei_sha256))`).all(String(jahr)) as { nummer: string; buchung_id: number }[]) {
    befunde.push({ code: 'RECHNUNG_OHNE_DATEI', grad: 'fehler', text: `Rechnung ${r.nummer} hat keine Rechnungsdatei an ihrer Buchung`, buchungId: r.buchung_id });
  }
  return befunde;
}
