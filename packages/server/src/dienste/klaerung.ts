import type { Db } from '../db/connect';
import { NichtGefundenFehler } from '../fehler';

export interface KlaerungEintrag {
  id: number;
  quelle: 'migration' | 'bankimport';
  quelleReferenz: string | null;
  datum: string | null;
  betragCent: number | null;
  text: string;
  vorschlagKonto: string | null;
  vorschlagGegenkonto: string | null;
  vorschlagSteuerschluessel: string | null;
  hinweis: string | null;
  status: 'offen' | 'erledigt';
}

export interface KlaerungEingabe {
  quelle: 'migration' | 'bankimport';
  quelleReferenz?: string;
  datum?: string | null;
  betragCent?: number | null;
  text: string;
  vorschlagKonto?: string | null;
  vorschlagGegenkonto?: string | null;
  vorschlagSteuerschluessel?: string | null;
  hinweis?: string | null;
}

export function schreibeKlaerung(db: Db, e: KlaerungEingabe): number {
  const info = db
    .prepare(
      `INSERT INTO klaerung (quelle, quelle_referenz, datum, betrag_cent, text, vorschlag_konto, vorschlag_gegenkonto, vorschlag_steuerschluessel, hinweis)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(e.quelle, e.quelleReferenz ?? null, e.datum ?? null, e.betragCent ?? null, e.text, e.vorschlagKonto ?? null, e.vorschlagGegenkonto ?? null, e.vorschlagSteuerschluessel ?? null, e.hinweis ?? null);
  return Number(info.lastInsertRowid);
}

export function leseKlaerung(db: Db, status?: 'offen' | 'erledigt'): KlaerungEintrag[] {
  const rows = db
    .prepare(`SELECT * FROM klaerung ${status ? 'WHERE status = ?' : ''} ORDER BY datum, id`)
    .all(...(status ? [status] : [])) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: r.id as number,
    quelle: r.quelle as KlaerungEintrag['quelle'],
    quelleReferenz: r.quelle_referenz as string | null,
    datum: r.datum as string | null,
    betragCent: r.betrag_cent as number | null,
    text: r.text as string,
    vorschlagKonto: r.vorschlag_konto as string | null,
    vorschlagGegenkonto: r.vorschlag_gegenkonto as string | null,
    vorschlagSteuerschluessel: r.vorschlag_steuerschluessel as string | null,
    hinweis: r.hinweis as string | null,
    status: r.status as KlaerungEintrag['status'],
  }));
}

export function erledigeKlaerung(db: Db, id: number): void {
  const info = db.prepare(`UPDATE klaerung SET status = 'erledigt' WHERE id = ?`).run(id);
  if (info.changes === 0) throw new NichtGefundenFehler(`Klärungseintrag ${id}`);
}

export function zaehleOffeneKlaerungen(db: Db, jahr?: number): number {
  const r = (
    jahr === undefined
      ? db.prepare(`SELECT COUNT(*) AS n FROM klaerung WHERE status = 'offen'`).get()
      : db.prepare(`SELECT COUNT(*) AS n FROM klaerung WHERE status = 'offen' AND (datum IS NULL OR substr(datum, 1, 4) = ?)`).get(String(jahr))
  ) as { n: number };
  return r.n;
}
