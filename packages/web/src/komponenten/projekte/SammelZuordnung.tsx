import type { Projekt, SammelErgebnis } from '@buchhaltung/shared';
import { useState } from 'react';
import { ProjektOptionen, projektWert } from './ProjektWahl';

const ergebnisText = (e: SammelErgebnis) => `${e.zugeordnet} zugeordnet, ${e.unveraendert} unverändert, ${e.ohneErfolgskonto} ohne Erfolgskonto übersprungen`;

/** Ordnet alle Buchungen der gefilterten Journalliste einem Projekt oder „allgemein“ zu. */
export function SammelZuordnung({ anzahl, projekte, onZuordnen, bestaetigung }: { anzahl: number; projekte: Projekt[]; onZuordnen: (projektId: number | null) => Promise<SammelErgebnis>; bestaetigung?: (projektId: number | null) => string | null }) {
  const [offen, setOffen] = useState(false);
  const [wahl, setWahl] = useState('');
  const [meldung, setMeldung] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  if (!offen) {
    return (
      <span className="sammel-zuordnung">
        <button type="button" className="text" disabled={anzahl === 0} onClick={() => { setOffen(true); setMeldung(null); }}>Projekt zuordnen …</button>
        {meldung && <span className="leise" role="status">{meldung}</span>}
      </span>
    );
  }
  const zuordnen = async () => {
    const frage = bestaetigung?.(projektWert(wahl));
    if (frage && !window.confirm(frage)) return;
    setLaeuft(true);
    try {
      setMeldung(ergebnisText(await onZuordnen(projektWert(wahl))));
      setOffen(false);
    } catch (e) {
      setMeldung(e instanceof Error ? e.message : 'Zuordnen fehlgeschlagen');
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <span className="sammel-zuordnung">
      <select aria-label={`Projekt für ${anzahl} Buchungen`} value={wahl} onChange={(e) => setWahl(e.target.value)}>
        <ProjektOptionen projekte={projekte} aktuell={null} />
      </select>
      <button type="button" disabled={laeuft} onClick={() => void zuordnen()}>{anzahl} Buchungen zuordnen</button>
      <button type="button" className="text" onClick={() => setOffen(false)}>Abbrechen</button>
      {meldung && <span className="leise" role="status">{meldung}</span>}
    </span>
  );
}
