import { useAgent } from '../../kontext/AgentKontext';
import { Icon } from '../shell/Icon';

/** Kopfleisten-Knopf, der die Assistent-Leiste umschaltet; das Abzeichen zählt offene Freigaben. */
export function AgentKnopf() {
  const { offen, umschalten, offeneFreigaben } = useAgent();
  return (
    <button type="button" className={`sekundaer agent-knopf${offen ? ' aktiv' : ''}`} onClick={umschalten} title="Assistent ein-/ausblenden (Alt+A)" aria-pressed={offen}>
      <Icon name="assistent" /> <span className="schmal-versteckt">Assistent</span>
      {offeneFreigaben > 0 && <span className="agent-abzeichen" aria-label={`${offeneFreigaben} offene Freigaben`}>{offeneFreigaben}</span>}
    </button>
  );
}
