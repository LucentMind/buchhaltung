import { useEffect, useState } from 'react';

export type Darstellung = 'system' | 'hell' | 'dunkel';

/** Gleicher Schlüssel wie im Vorab-Skript in index.html, das data-theme vor dem ersten Zeichnen setzt. */
export const K_DARSTELLUNG = 'buchhaltung.darstellung';
const DUNKEL_ABFRAGE = '(prefers-color-scheme: dark)';

export function gespeicherteDarstellung(): Darstellung {
  try {
    const wert = localStorage.getItem(K_DARSTELLUNG);
    return wert === 'hell' || wert === 'dunkel' ? wert : 'system';
  } catch {
    return 'system';
  }
}

/** Aufgelöstes Schema: bei „System“ entscheidet die Einstellung des Betriebssystems. */
export function aufgeloest(d: Darstellung, systemDunkel: boolean): 'light' | 'dark' {
  if (d === 'system') return systemDunkel ? 'dark' : 'light';
  return d === 'dunkel' ? 'dark' : 'light';
}

const systemDunkel = () => typeof window.matchMedia === 'function' && window.matchMedia(DUNKEL_ABFRAGE).matches;

/** Hält data-theme auf <html> aktuell, speichert die Wahl und folgt bei „System“ dem Wechsel des Betriebssystems. */
export function useDarstellung(): [Darstellung, (d: Darstellung) => void] {
  const [darstellung, setDarstellung] = useState<Darstellung>(gespeicherteDarstellung);
  useEffect(() => {
    const anwenden = () => { document.documentElement.dataset.theme = aufgeloest(darstellung, systemDunkel()); };
    anwenden();
    try {
      if (darstellung === 'system') localStorage.removeItem(K_DARSTELLUNG);
      else localStorage.setItem(K_DARSTELLUNG, darstellung);
    } catch { /* ignorieren */ }
    if (darstellung !== 'system' || typeof window.matchMedia !== 'function') return;
    const abfrage = window.matchMedia(DUNKEL_ABFRAGE);
    abfrage.addEventListener('change', anwenden);
    return () => abfrage.removeEventListener('change', anwenden);
  }, [darstellung]);
  return [darstellung, setDarstellung];
}
