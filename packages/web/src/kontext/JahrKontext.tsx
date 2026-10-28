import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

interface JahrWert {
  jahr: number;
  setJahr: (j: number) => void;
}
const JahrContext = createContext<JahrWert | null>(null);
const SCHLUESSEL = 'buchhaltung.jahr';

function startJahr(): number {
  try {
    const gespeichert = Number(localStorage.getItem(SCHLUESSEL));
    if (gespeichert >= 2000 && gespeichert <= 2100) return gespeichert;
  } catch {
    /* localStorage nicht verfügbar */
  }
  return new Date().getFullYear();
}

export function JahrProvider({ children }: { children: ReactNode }) {
  const [jahr, setJahrState] = useState(startJahr);
  const wert = useMemo<JahrWert>(
    () => ({
      jahr,
      setJahr: (j) => {
        setJahrState(j);
        try {
          localStorage.setItem(SCHLUESSEL, String(j));
        } catch {
          /* ignorieren */
        }
      },
    }),
    [jahr],
  );
  return <JahrContext.Provider value={wert}>{children}</JahrContext.Provider>;
}

export function useJahr(): JahrWert {
  const w = useContext(JahrContext);
  if (!w) throw new Error('useJahr außerhalb von JahrProvider');
  return w;
}
