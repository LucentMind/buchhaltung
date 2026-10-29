import { EinstellungenSchema, RueckstellungEingabeSchema, type Einstellungen, type RueckstellungEingabe } from '@buchhaltung/shared';
import type { Db } from '../db/connect';

const SCHLUESSEL: Record<keyof Einstellungen, string> = {
  hebesatzProzent: 'hebesatz_prozent',
  verlustvortragKstCent: 'verlustvortrag_kst_cent',
  verlustvortragGewstCent: 'verlustvortrag_gewst_cent',
  verlustvortragStandJahr: 'verlustvortrag_stand_jahr',
};

export function leseEinstellungen(db: Db): Einstellungen {
  const werte = new Map(
    (db.prepare('SELECT schluessel, wert FROM einstellung').all() as { schluessel: string; wert: string }[]).map((r) => [r.schluessel, r.wert]),
  );
  const roh: Record<string, unknown> = {};
  for (const [feld, schluessel] of Object.entries(SCHLUESSEL)) {
    const w = werte.get(schluessel);
    if (w === undefined) continue;
    roh[feld] = w === 'null' ? null : Number(w);
  }
  return EinstellungenSchema.parse(roh);
}

export function schreibeEinstellungen(db: Db, e: Einstellungen): Einstellungen {
  const upsert = db.prepare('INSERT OR REPLACE INTO einstellung (schluessel, wert) VALUES (?, ?)');
  db.transaction(() => {
    for (const [feld, schluessel] of Object.entries(SCHLUESSEL) as [keyof Einstellungen, string][]) {
      const wert = e[feld];
      upsert.run(schluessel, wert === null ? 'null' : String(wert));
    }
  })();
  return leseEinstellungen(db);
}

const ueberschriebenSchluessel = (jahr: number) => `rueckstellung_ueberschrieben_${jahr}`;

/** Vom Benutzer überschriebene Jahressteuern eines Jahres (z. B. aus dem Bescheid); null, wenn berechnet wird. */
export function leseUeberschriebeneSteuern(db: Db, jahr: number): RueckstellungEingabe | null {
  const r = db.prepare('SELECT wert FROM einstellung WHERE schluessel = ?').get(ueberschriebenSchluessel(jahr)) as { wert: string } | undefined;
  if (!r) return null;
  try {
    const p = RueckstellungEingabeSchema.safeParse(JSON.parse(r.wert));
    return p.success ? p.data : null;
  } catch {
    return null;
  }
}

export function schreibeUeberschriebeneSteuern(db: Db, jahr: number, werte: RueckstellungEingabe | null): void {
  if (werte === null) db.prepare('DELETE FROM einstellung WHERE schluessel = ?').run(ueberschriebenSchluessel(jahr));
  else db.prepare('INSERT OR REPLACE INTO einstellung (schluessel, wert) VALUES (?, ?)').run(ueberschriebenSchluessel(jahr), JSON.stringify(werte));
}
