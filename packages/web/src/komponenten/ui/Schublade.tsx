import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Icon } from '../shell/Icon';

const FOKUSSIERBAR = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Formular-Schublade am rechten Rand; die Liste dahinter bleibt sichtbar. Der Fokus geht beim Öffnen hinein, bleibt darin und kehrt beim Schließen zum Auslöser zurück. */
export function Schublade({ titel, offen, onSchliessen, breit = false, children }: { titel: string; offen: boolean; onSchliessen: () => void; breit?: boolean; children: ReactNode }) {
  useEffect(() => {
    if (!offen) return;
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSchliessen();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [offen, onSchliessen]);
  const rahmen = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!offen) return;
    const vorher = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = rahmen.current;
    if (dialog && !dialog.contains(document.activeElement)) {
      (dialog.querySelector<HTMLElement>(`.schublade-inhalt :is(${FOKUSSIERBAR})`) ?? dialog).focus();
    }
    return () => vorher?.focus();
  }, [offen]);
  const tabFalle = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Tab') return;
    const felder = [...e.currentTarget.querySelectorAll<HTMLElement>(FOKUSSIERBAR)];
    const erstes = felder[0];
    const letztes = felder[felder.length - 1];
    if (!erstes || !letztes) { e.preventDefault(); return; }
    if (e.shiftKey && (document.activeElement === erstes || document.activeElement === e.currentTarget)) { e.preventDefault(); letztes.focus(); }
    else if (!e.shiftKey && document.activeElement === letztes) { e.preventDefault(); erstes.focus(); }
  };
  if (!offen) return null;
  return (
    <>
      <div className="schublade-abdeckung" aria-hidden="true" onClick={onSchliessen} />
      <aside ref={rahmen} className={breit ? 'schublade breit' : 'schublade'} role="dialog" aria-modal="true" aria-label={titel} tabIndex={-1} onKeyDown={tabFalle}>
        <div className="schublade-kopf">
          <h2>{titel}</h2>
          <button type="button" className="icon" aria-label="Schließen" onClick={onSchliessen}><Icon name="schliessen" /></button>
        </div>
        <div className="schublade-inhalt">{children}</div>
      </aside>
    </>
  );
}
