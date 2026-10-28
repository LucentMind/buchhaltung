import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useProtokoll } from '../api/hooks';
import { protokollAktion } from '../komponenten/anzeige';
import { ExportKnoepfe } from '../komponenten/ExportKnoepfe';
import { Icon, type IconName } from '../komponenten/shell/Icon';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useJahr } from '../kontext/JahrKontext';

const ICON: Record<string, IconName> = { jahr_abgeschlossen: 'schloss', jahr_entsperrt: 'warnung', geloescht: 'fehler' };

export function Protokoll() {
  const { jahr } = useJahr();
  const [alle, setAlle] = useState(false);
  const { data = [], isLoading } = useProtokoll(alle ? undefined : jahr);
  return (
    <section>
      <Seitenkopf bereich="System" titel={`Änderungsprotokoll ${alle ? '(alle Jahre)' : jahr}`}>
        <label className="schalter"><input type="checkbox" checked={alle} onChange={(e) => setAlle(e.target.checked)} /> alle Jahre</label>
        {!alle && <ExportKnoepfe art="protokoll" jahr={jahr} />}
      </Seitenkopf>
      {isLoading ? <p>Lade …</p> : data.length === 0 ? <p className="leerzustand">Keine Einträge.</p> : (
        <ol className="karte ohne-rand-innen protokoll">
          {data.map((p) => (
            <li key={p.id}>
              <span className="protokoll-zeit">{new Date(p.zeitpunkt).toLocaleString('de-DE')}</span>
              <span className="protokoll-aktion"><Icon name={ICON[p.aktion] ?? 'buchen'} groesse={16} />{protokollAktion(p.aktion)}{alle && <span className="leise"> · GJ {p.jahr}</span>}</span>
              <span className="protokoll-rest">
                {p.begruendung && <span className="leise">„{p.begruendung}“</span>}
                {p.buchungId !== null && p.aktion !== 'geloescht' && <Link to={`/buchen?beleg=${p.buchungId}`}>Buchung öffnen</Link>}
                {(p.vorher !== null || p.nachher !== null) && (
                  <details>
                    <summary>Vorher/Nachher</summary>
                    <pre className="protokoll-daten">{JSON.stringify({ vorher: p.vorher, nachher: p.nachher }, null, 2)}</pre>
                  </details>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
