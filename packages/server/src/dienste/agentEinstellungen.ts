import { MODELLE, STANDARD_BUDGET_USD, STANDARD_MODELL, type Modell } from '@buchhaltung/shared';
import type { Db } from '../db/connect';
import { ValidierungsFehler } from '../fehler';

export interface AgentEinstellungen { modell: Modell; budgetUsd: number }

export function leseAgentEinstellungen(db: Db): AgentEinstellungen {
  const werte = new Map((db.prepare(`SELECT schluessel, wert FROM einstellung WHERE schluessel IN ('agent_modell', 'agent_budget_usd')`).all() as { schluessel: string; wert: string }[]).map((r) => [r.schluessel, r.wert]));
  const modell = werte.get('agent_modell');
  const budget = Number(werte.get('agent_budget_usd'));
  return {
    modell: (MODELLE as readonly string[]).includes(modell ?? '') ? (modell as Modell) : STANDARD_MODELL,
    budgetUsd: Number.isFinite(budget) && budget > 0 ? budget : STANDARD_BUDGET_USD,
  };
}

export function schreibeAgentEinstellungen(db: Db, e: AgentEinstellungen): AgentEinstellungen {
  if (!(MODELLE as readonly string[]).includes(e.modell)) throw new ValidierungsFehler(`Unbekanntes Modell ${e.modell}`);
  if (!Number.isFinite(e.budgetUsd) || e.budgetUsd <= 0 || e.budgetUsd > 1000) throw new ValidierungsFehler('Budget muss zwischen 0 und 1000 USD liegen');
  const upsert = db.prepare('INSERT OR REPLACE INTO einstellung (schluessel, wert) VALUES (?, ?)');
  db.transaction(() => {
    upsert.run('agent_modell', e.modell);
    upsert.run('agent_budget_usd', String(e.budgetUsd));
  })();
  return leseAgentEinstellungen(db);
}
