import { BELEGEINGANG_MODI, BelegeingangEinstellungenSchema, MODELLE, STANDARD_BELEGEINGANG, type BelegeingangEinstellungen, type BelegeingangModus, type Modell } from '@buchhaltung/shared';
import type { Db } from '../db/connect';

const SCHLUESSEL = { modus: 'belegeingang_claude', deckelUsd: 'belegeingang_deckel_usd', modell: 'belegeingang_modell' } as const;

export function leseBelegeingangEinstellungen(db: Db): BelegeingangEinstellungen {
  const werte = new Map((db.prepare(`SELECT schluessel, wert FROM einstellung WHERE schluessel LIKE 'belegeingang_%'`).all() as { schluessel: string; wert: string }[]).map((r) => [r.schluessel, r.wert]));
  const modus = werte.get(SCHLUESSEL.modus) ?? '';
  const deckel = Number(werte.get(SCHLUESSEL.deckelUsd));
  const modell = werte.get(SCHLUESSEL.modell) ?? '';
  return {
    modus: (BELEGEINGANG_MODI as readonly string[]).includes(modus) ? (modus as BelegeingangModus) : STANDARD_BELEGEINGANG.modus,
    deckelUsd: Number.isFinite(deckel) && deckel >= 0 ? deckel : STANDARD_BELEGEINGANG.deckelUsd,
    modell: (MODELLE as readonly string[]).includes(modell) ? (modell as Modell) : STANDARD_BELEGEINGANG.modell,
  };
}

export function schreibeBelegeingangEinstellungen(db: Db, e: BelegeingangEinstellungen): BelegeingangEinstellungen {
  const g = BelegeingangEinstellungenSchema.parse(e);
  const upsert = db.prepare('INSERT OR REPLACE INTO einstellung (schluessel, wert) VALUES (?, ?)');
  db.transaction(() => {
    upsert.run(SCHLUESSEL.modus, g.modus);
    upsert.run(SCHLUESSEL.deckelUsd, String(g.deckelUsd));
    upsert.run(SCHLUESSEL.modell, g.modell);
  })();
  return leseBelegeingangEinstellungen(db);
}
