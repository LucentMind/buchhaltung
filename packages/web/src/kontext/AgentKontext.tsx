import type { Seitenkontext } from '@buchhaltung/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

type Auswahl = NonNullable<Seitenkontext['auswahl']> | null;
interface AgentWert {
  offen: boolean;
  setOffen: (o: boolean) => void;
  umschalten: () => void;
  unterhaltungId: number | null;
  setUnterhaltungId: (id: number | null) => void;
  /** Markierte Buchung oder Konto der aktuellen Seite; Seiten setzen das selbst. */
  auswahl: Auswahl;
  setAuswahl: (a: Auswahl) => void;
  /** Offene Freigaben, damit der Header-Button ein Abzeichen zeigen kann, auch bei geschlossener Leiste. */
  offeneFreigaben: number;
  setOffeneFreigaben: (n: number) => void;
}
const Ctx = createContext<AgentWert | null>(null);
const K_OFFEN = 'buchhaltung.agent.offen';
const K_UNTERHALTUNG = 'buchhaltung.agent.unterhaltung';

function lies(schluessel: string): string | null {
  try { return localStorage.getItem(schluessel); } catch { return null; }
}
function schreib(schluessel: string, wert: string | null): void {
  try { if (wert === null) localStorage.removeItem(schluessel); else localStorage.setItem(schluessel, wert); } catch { /* ignorieren */ }
}

export function AgentProvider({ children }: { children: ReactNode }) {
  const [offen, setOffenState] = useState(() => lies(K_OFFEN) === '1');
  const [unterhaltungId, setUnterhaltungState] = useState<number | null>(() => { const v = Number(lies(K_UNTERHALTUNG)); return v > 0 ? v : null; });
  const [auswahl, setAuswahl] = useState<Auswahl>(null);
  const [offeneFreigaben, setOffeneFreigaben] = useState(0);
  const setOffen = useCallback((o: boolean) => { setOffenState(o); schreib(K_OFFEN, o ? '1' : '0'); }, []);
  const setUnterhaltungId = useCallback((id: number | null) => { setUnterhaltungState(id); schreib(K_UNTERHALTUNG, id === null ? null : String(id)); }, []);
  useEffect(() => {
    // `code` statt `key`: unter macOS liefert Alt+A das Sonderzeichen „å“.
    const taste = (e: KeyboardEvent) => { if (e.altKey && e.code === 'KeyA') { e.preventDefault(); setOffen(!offen); } };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [offen, setOffen]);
  const wert = useMemo<AgentWert>(() => ({ offen, setOffen, umschalten: () => setOffen(!offen), unterhaltungId, setUnterhaltungId, auswahl, setAuswahl, offeneFreigaben, setOffeneFreigaben }), [offen, setOffen, unterhaltungId, setUnterhaltungId, auswahl, offeneFreigaben]);
  return <Ctx.Provider value={wert}>{children}</Ctx.Provider>;
}

export function useAgent(): AgentWert {
  const w = useContext(Ctx);
  if (!w) throw new Error('useAgent außerhalb von AgentProvider');
  return w;
}
