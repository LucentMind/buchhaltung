import { useEffect, type RefObject } from 'react';

/** Schließt ein Popover bei Klick außerhalb von `ref` oder bei Escape. */
export function useAussenKlick(ref: RefObject<HTMLElement>, offen: boolean, schliessen: () => void): void {
  useEffect(() => {
    if (!offen) return;
    const klick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) schliessen();
    };
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') schliessen();
    };
    document.addEventListener('mousedown', klick);
    document.addEventListener('keydown', taste);
    return () => {
      document.removeEventListener('mousedown', klick);
      document.removeEventListener('keydown', taste);
    };
  }, [ref, offen, schliessen]);
}
