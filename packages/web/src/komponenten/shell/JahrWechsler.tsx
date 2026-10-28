import type { GeschaeftsjahrStatus } from '@buchhaltung/shared';
import { useCallback, useRef, useState } from 'react';
import { useGeschaeftsjahre } from '../../api/hooks';
import { useJahr } from '../../kontext/JahrKontext';
import { datumDe } from '../anzeige';
import { useAussenKlick } from '../ui/useAussenKlick';
import { Icon, type IconName } from './Icon';

const STATUS: Record<GeschaeftsjahrStatus, { text: string; klasse: string; icon: IconName | null }> = {
  offen: { text: 'offen', klasse: 'chip chip-akzent', icon: null },
  abgeschlossen: { text: 'abgeschlossen', klasse: 'chip', icon: 'schloss' },
  geaendert_nach_abschluss: { text: 'geändert nach Abschluss', klasse: 'chip chip-warnung', icon: 'warnung' },
};

/** Status als Chip; `kompakt` zeigt nur das Symbol (Text als Titel und für Screenreader), damit der Jahreswechsler fest breit bleibt. */
export function JahrStatusChip({ status, kompakt = false }: { status: GeschaeftsjahrStatus; kompakt?: boolean }) {
  const s = STATUS[status];
  return (
    <span className={s.klasse} title={s.text}>
      {s.icon ? <Icon name={s.icon} groesse={12} /> : <span className="punkt" aria-hidden="true" />}
      <span className={kompakt ? 'unsichtbar' : 'schmal-versteckt'}>{s.text}</span>
    </span>
  );
}

export function JahrWechsler() {
  const { jahr, setJahr } = useJahr();
  const { data: jahre = [] } = useGeschaeftsjahre();
  const [offen, setOffen] = useState(false);
  const rahmen = useRef<HTMLDivElement>(null);
  const schliessen = useCallback(() => setOffen(false), []);
  useAussenKlick(rahmen, offen, schliessen);

  const aktuell = new Date().getFullYear();
  const optionen = [...new Set([aktuell, aktuell + 1, jahr, ...jahre.map((j) => j.jahr)])].sort((a, b) => b - a);
  const kleinstes = optionen[optionen.length - 1] ?? jahr;
  const groesstes = optionen[0] ?? jahr;
  const gj = (j: number) => jahre.find((x) => x.jahr === j);
  const zusatz = (j: number) => {
    const g = gj(j);
    if (!g) return 'noch nicht angelegt';
    if (g.status === 'abgeschlossen' && g.abgeschlossenAm) return `abgeschlossen ${datumDe(g.abgeschlossenAm.slice(0, 10))}`;
    return STATUS[g.status].text;
  };

  return (
    <div className="jahr-wechsler" ref={rahmen}>
      <div role="group" aria-label="Geschäftsjahr" className="jahr-gruppe">
        <button type="button" className="icon" aria-label="Vorjahr" disabled={jahr <= kleinstes} onClick={() => setJahr(jahr - 1)}><Icon name="pfeilLinks" /></button>
        <button type="button" className="jahr-knopf" aria-haspopup="listbox" aria-expanded={offen} onClick={() => setOffen(!offen)}>
          GJ {jahr} <JahrStatusChip status={gj(jahr)?.status ?? 'offen'} kompakt />
        </button>
        <button type="button" className="icon" aria-label="Folgejahr" disabled={jahr >= groesstes} onClick={() => setJahr(jahr + 1)}><Icon name="pfeilRechts" /></button>
      </div>
      {offen && (
        <ul role="listbox" aria-label="Geschäftsjahr wählen" className="jahr-liste">
          {optionen.map((j) => (
            <li key={j} role="option" aria-selected={j === jahr}>
              <button type="button" onClick={() => { setJahr(j); setOffen(false); }}>
                <span>{j}</span><span className="leise">{zusatz(j)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
