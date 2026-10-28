import { useCallback, useState } from 'react';

export const BREITE_STANDARD = 420;
export const BREITE_MIN = 320;
export const BREITE_MAX = 960;
/** Navigationsleiste plus Mindestbreite des Seiteninhalts; mehr nimmt die Assistent-Leiste nie weg. */
const RESERVIERT = 232 + 420;
const K_BREITE = 'buchhaltung.agent.breite';

/** Gleiche Grenzen wie `clamp()` in agent.css: nie schmaler als BREITE_MIN, nie breiter als Fenster minus RESERVIERT. */
export function begrenzeBreite(px: number, fensterBreite: number): number {
  const max = Math.max(BREITE_MIN, Math.min(BREITE_MAX, fensterBreite - RESERVIERT));
  return Math.round(Math.min(max, Math.max(BREITE_MIN, px)));
}

function lies(): number {
  try {
    const v = Number(localStorage.getItem(K_BREITE));
    return v >= BREITE_MIN && v <= BREITE_MAX ? v : BREITE_STANDARD;
  } catch {
    return BREITE_STANDARD;
  }
}

/** Breite der Assistent-Leiste in px, je Browser gespeichert. */
export function useLeistenBreite(): [number, (px: number) => void] {
  const [breite, setBreiteState] = useState(lies);
  const setBreite = useCallback((px: number) => {
    const b = begrenzeBreite(px, window.innerWidth);
    setBreiteState(b);
    try { localStorage.setItem(K_BREITE, String(b)); } catch { /* ignorieren */ }
  }, []);
  return [breite, setBreite];
}
