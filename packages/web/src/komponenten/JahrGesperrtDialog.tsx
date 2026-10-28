import type { JahrGesperrtDetails } from '@buchhaltung/shared';
import { useState } from 'react';
import { StatusText } from './ui/Chip';

interface Props {
  details: JahrGesperrtDetails;
  onBestaetigen: (begruendung: string) => void;
  onAbbrechen: () => void;
  onKorrekturImOffenenJahr: () => void;
  laeuft?: boolean;
  fehler?: string | null;
}

const datum = (iso: string | null) => (iso ? new Date(iso).toLocaleString('de-DE') : 'unbekannt');

export function JahrGesperrtDialog({ details, onBestaetigen, onAbbrechen, onKorrekturImOffenenJahr, laeuft = false, fehler = null }: Props) {
  const [begruendung, setBegruendung] = useState('');
  const [jahreszahl, setJahreszahl] = useState('');
  const bereit = begruendung.trim().length >= 5 && jahreszahl.trim() === String(details.jahr) && !laeuft;
  return (
    <div className="dialog-hintergrund" role="presentation">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="sperr-titel">
        <h2 id="sperr-titel">Jahr {details.jahr} ist abgeschlossen</h2>
        <p>Abgeschlossen am {datum(details.abgeschlossenAm)}.</p>
        <ul>
          {details.folgejahre.length > 0 && (
            <li>Die Folgejahre {details.folgejahre.join(', ')} erhalten neue Eröffnungssalden; ihre Abschlüsse müssen wiederholt werden.</li>
          )}
          {details.ebilanzExportiertAm && (
            <li>Für dieses Jahr wurde am {datum(details.ebilanzExportiertAm)} eine E-Bilanz exportiert. Nach der Änderung weicht sie von den Büchern ab; ggf. ist eine berichtigte E-Bilanz nötig.</li>
          )}
          <li>Jede Änderung in diesem Jahr wird mit Vorher/Nachher protokolliert.</li>
        </ul>
        <label>
          Begründung
          <textarea value={begruendung} onChange={(e) => setBegruendung(e.target.value)} rows={3} />
        </label>
        <label>
          Zur Bestätigung die Jahreszahl eintippen
          <input value={jahreszahl} onChange={(e) => setJahreszahl(e.target.value)} inputMode="numeric" />
        </label>
        {fehler && <p><StatusText ton="fehler">{fehler}</StatusText></p>}
        <div className="aktionen">
          <button type="button" className="sekundaer" disabled={laeuft} onClick={onAbbrechen}>Abbrechen</button>
          <button type="button" className="sekundaer" disabled={laeuft} onClick={onKorrekturImOffenenJahr}>Stattdessen im offenen Jahr korrigieren</button>
          <button type="button" className="gefahr" disabled={!bereit} onClick={() => onBestaetigen(begruendung.trim())}>Jahr entsperren</button>
        </div>
      </div>
    </div>
  );
}
