import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Icon } from '../shell/Icon';
import { useAussenKlick } from './useAussenKlick';

export interface MenuePunkt { name: string; onWahl: () => void; gefahr?: boolean; deaktiviert?: boolean; titel?: string }

/** Menü „⋯“ für Zeilenaktionen; gefährliche Punkte stehen rot und am Ende. */
export function Menue({ label, punkte }: { label: string; punkte: MenuePunkt[] }) {
  const [lage, setLage] = useState<CSSProperties | null>(null);
  const offen = lage !== null;
  const rahmen = useRef<HTMLDivElement>(null);
  const knopf = useRef<HTMLButtonElement>(null);
  const schliessen = useCallback(() => setLage(null), []);
  useAussenKlick(rahmen, offen, schliessen);
  useEffect(() => {
    if (!offen) return;
    window.addEventListener('scroll', schliessen, true);
    window.addEventListener('resize', schliessen);
    return () => {
      window.removeEventListener('scroll', schliessen, true);
      window.removeEventListener('resize', schliessen);
    };
  }, [offen, schliessen]);
  /** Feste Lage am Auslöser, damit Tabellen und Karten mit overflow die Liste nicht abschneiden. */
  const oeffnen = () => {
    const r = knopf.current?.getBoundingClientRect();
    if (!r) return setLage({});
    const geschaetzteHoehe = punkte.length * 40 + 16;
    const rechts = window.innerWidth - r.right;
    const unten = r.bottom + 4 + geschaetzteHoehe <= window.innerHeight;
    setLage(unten ? { top: r.bottom + 4, right: rechts } : { bottom: window.innerHeight - r.top + 4, right: rechts });
  };
  return (
    <div className="menue" ref={rahmen}>
      <button type="button" className="icon" ref={knopf} aria-label={label} aria-haspopup="menu" aria-expanded={offen} onClick={() => (offen ? schliessen() : oeffnen())}><Icon name="mehr" /></button>
      {offen && (
        <div role="menu" className="menue-liste" style={{ position: 'fixed', ...lage }}>
          {punkte.map((p) => (
            <button key={p.name} type="button" role="menuitem" className={p.gefahr ? 'menue-punkt gefahr-text' : 'menue-punkt'} disabled={p.deaktiviert} title={p.titel} onClick={() => { schliessen(); p.onWahl(); }}>
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
