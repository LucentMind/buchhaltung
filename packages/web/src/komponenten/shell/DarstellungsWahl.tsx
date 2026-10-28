import { useCallback, useRef, useState } from 'react';
import { useAussenKlick } from '../ui/useAussenKlick';
import { useDarstellung, type Darstellung } from './darstellung';
import { Icon, type IconName } from './Icon';

const WAHL: { wert: Darstellung; name: string; icon: IconName }[] = [
  { wert: 'hell', name: 'Hell', icon: 'sonne' },
  { wert: 'dunkel', name: 'Dunkel', icon: 'mond' },
  { wert: 'system', name: 'Wie das System', icon: 'bildschirm' },
];

/** Kopfleisten-Knopf für helles, dunkles oder vom System bestimmtes Erscheinungsbild. */
export function DarstellungsWahl() {
  const [darstellung, setDarstellung] = useDarstellung();
  const [offen, setOffen] = useState(false);
  const rahmen = useRef<HTMLDivElement>(null);
  const schliessen = useCallback(() => setOffen(false), []);
  useAussenKlick(rahmen, offen, schliessen);
  const aktuell = WAHL.find((w) => w.wert === darstellung)!;
  return (
    <div className="export-menue" ref={rahmen}>
      <button type="button" className="icon darstellung-knopf" aria-label={`Darstellung: ${aktuell.name}`} title={`Darstellung: ${aktuell.name}`} aria-haspopup="menu" aria-expanded={offen} onClick={() => setOffen(!offen)}>
        <Icon name={aktuell.icon} />
      </button>
      {offen && (
        <div role="menu" className="menue-liste export-liste darstellung-liste">
          {WAHL.map((w) => (
            <button key={w.wert} type="button" role="menuitemradio" aria-checked={w.wert === darstellung} className="menue-punkt" onClick={() => { setDarstellung(w.wert); schliessen(); }}>
              <Icon name={w.icon} groesse={16} /> {w.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
