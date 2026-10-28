import { useCallback, useRef, useState } from 'react';
import { Icon } from './shell/Icon';
import { useAussenKlick } from './ui/useAussenKlick';

export type AuswertungsArt = 'journal' | 'kontenblatt' | 'saldenliste' | 'bilanz' | 'guv' | 'anlagenspiegel' | 'protokoll';

/** Export-Knopf (nur Symbol) mit Auswahl PDF oder CSV; der Server liefert die Datei als Anhang. */
export function ExportKnoepfe({ art, jahr, konto }: { art: AuswertungsArt; jahr: number; konto?: string }) {
  const [offen, setOffen] = useState(false);
  const rahmen = useRef<HTMLDivElement>(null);
  const schliessen = useCallback(() => setOffen(false), []);
  useAussenKlick(rahmen, offen, schliessen);
  const query = `jahr=${jahr}${konto ? `&konto=${konto}` : ''}`;
  return (
    <div className="export-menue" ref={rahmen}>
      <button type="button" className="sekundaer icon-knopf" aria-label="Exportieren" title="Exportieren (PDF oder CSV)" aria-haspopup="menu" aria-expanded={offen} onClick={() => setOffen(!offen)}>
        <Icon name="herunterladen" />
      </button>
      {offen && (
        <div role="menu" className="menue-liste export-liste">
          <a role="menuitem" className="menue-punkt" href={`/api/exporte/auswertung/${art}/pdf?${query}`} download onClick={schliessen}>PDF<span className="leise">zum Ablegen und Drucken</span></a>
          <a role="menuitem" className="menue-punkt" href={`/api/exporte/auswertung/${art}/csv?${query}`} download onClick={schliessen}>CSV<span className="leise">für die Tabellenkalkulation</span></a>
        </div>
      )}
    </div>
  );
}
