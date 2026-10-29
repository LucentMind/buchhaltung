import { useState, type ReactNode } from 'react';

interface Props {
  titel: string;
  /** Was gebucht bzw. geändert wird: Rechnungsnummer, Betrag, Folge. */
  children: ReactNode;
  /** Zeigt ein Pflichtfeld „Begründung“; der Text geht an `onBestaetigen`. */
  begruendung?: boolean;
  bestaetigenText?: string;
  onBestaetigen: (begruendung: string) => void;
  onAbbrechen: () => void;
}

/** Rückfrage vor Aktionen, die sich nicht einfach zurücknehmen lassen. */
export function BestaetigenDialog({ titel, children, begruendung = false, bestaetigenText = 'Bestätigen', onBestaetigen, onAbbrechen }: Props) {
  const [grund, setGrund] = useState('');
  const bereit = !begruendung || grund.trim().length > 0;
  return (
    <div className="dialog-hintergrund" role="presentation">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="bestaetigen-titel">
        <h2 id="bestaetigen-titel">{titel}</h2>
        {children}
        {begruendung && (
          <label>
            Begründung
            <textarea value={grund} onChange={(e) => setGrund(e.target.value)} rows={3} />
          </label>
        )}
        <div className="aktionen">
          <button type="button" className="sekundaer" autoFocus onClick={onAbbrechen}>Abbrechen</button>
          <button type="button" disabled={!bereit} onClick={() => onBestaetigen(grund.trim())}>{bestaetigenText}</button>
        </div>
      </div>
    </div>
  );
}
