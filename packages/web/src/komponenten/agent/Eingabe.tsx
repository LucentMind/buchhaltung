import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '../shell/Icon';

interface Props {
  laeuft: boolean;
  deaktiviert?: boolean;
  /** Liefert `false`, wenn das Senden scheiterte; dann bleibt der Text im Feld stehen. */
  onSenden: (text: string) => Promise<boolean | void> | boolean | void;
  onStopp: () => void;
  /** Über dem Textfeld, z. B. Anhang-Chips. */
  oben?: ReactNode;
  /** Links in der Werkzeugzeile, z. B. die Büroklammer. */
  werkzeuge?: ReactNode;
}

/** Höchstens so hoch wächst das Textfeld, danach scrollt es. */
const MAX_HOEHE = 200;

export function Eingabe({ laeuft, deaktiviert, onSenden, onStopp, oben, werkzeuge }: Props) {
  const [text, setText] = useState('');
  const feld = useRef<HTMLTextAreaElement>(null);
  const [sendet, setSendet] = useState(false);
  // Mit dem Inhalt wachsen: erst auf auto setzen, dann die Scrollhöhe übernehmen.
  useLayoutEffect(() => {
    const f = feld.current;
    if (!f) return;
    f.style.height = 'auto';
    f.style.height = `${Math.min(f.scrollHeight, MAX_HOEHE)}px`;
  }, [text]);
  const senden = async () => {
    const t = text.trim();
    if (!t || deaktiviert || sendet) return;
    setSendet(true);
    try {
      const ok = await onSenden(t);
      // Nur bei Erfolg leeren, und nur wenn der Nutzer währenddessen nichts anderes getippt hat.
      if (ok !== false) setText((aktuell) => (aktuell.trim() === t ? '' : aktuell));
    } finally {
      setSendet(false);
      feld.current?.focus();
    }
  };
  const taste = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void senden(); }
  };
  return (
    <div className="agent-eingabe">
      <div className="agent-eingabe-box" onClick={(e) => { if (e.target === e.currentTarget) feld.current?.focus(); }}>
        {oben}
        <textarea ref={feld} rows={1} placeholder="Frage oder Auftrag an den Assistenten …" aria-label="Nachricht an den Assistenten" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={taste} disabled={deaktiviert} />
        <div className="agent-eingabe-leiste">
          {werkzeuge}
          <span className="agent-tastenhinweis">Enter sendet · Shift+Enter neue Zeile</span>
          {laeuft
            ? <button type="button" className="agent-senden stopp" onClick={onStopp} aria-label="Stopp" title="Antwort abbrechen"><Icon name="stopp" groesse={16} /></button>
            : <button type="button" className="agent-senden" onClick={() => void senden()} disabled={deaktiviert || sendet || !text.trim()} aria-label="Senden" title="Senden (Enter)"><Icon name="senden" groesse={18} /></button>}
        </div>
      </div>
    </div>
  );
}
