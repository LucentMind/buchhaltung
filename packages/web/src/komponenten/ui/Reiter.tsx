import type { ReactNode } from 'react';

interface Props<T extends string> {
  label: string;
  reiter: { wert: T; name: string; anzahl?: number }[];
  aktiv: T;
  onWahl: (wert: T) => void;
  /** Steht rechts in der Reiterzeile (Schalter, Filter). */
  children?: ReactNode;
}

export function Reiter<T extends string>({ label, reiter, aktiv, onWahl, children }: Props<T>) {
  return (
    <div className="reiter-leiste">
      <div role="tablist" aria-label={label} className="reiter-liste">
        {reiter.map((r) => (
          <button key={r.wert} type="button" role="tab" aria-selected={r.wert === aktiv} className="reiter-knopf" onClick={() => onWahl(r.wert)}>
            {r.name}{r.anzahl !== undefined && <span className="leise"> · {r.anzahl}</span>}
          </button>
        ))}
      </div>
      {children && <div className="reiter-zusatz">{children}</div>}
    </div>
  );
}
