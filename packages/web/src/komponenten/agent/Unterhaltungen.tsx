import type { AgentUnterhaltung } from '@buchhaltung/shared';
import { useState } from 'react';
import { Icon } from '../shell/Icon';
import { Menue } from '../ui/Menue';

interface Props {
  liste: AgentUnterhaltung[];
  aktiv: AgentUnterhaltung | null;
  onWaehlen: (id: number) => void;
  onNeu: () => void;
  onUmbenennen: (id: number, titel: string) => void;
  onLoeschen: (id: number) => void;
  onSchliessen: () => void;
}

/** Kopfzeile der Leiste: Wahl der Unterhaltung, neue Unterhaltung, Verwalten-Menü und Schließen. */
export function Unterhaltungen({ liste, aktiv, onWaehlen, onNeu, onUmbenennen, onLoeschen, onSchliessen }: Props) {
  const [bearbeite, setBearbeite] = useState(false);
  const [titel, setTitel] = useState('');
  if (aktiv && bearbeite) {
    return (
      <form className="agent-umbenennen" onSubmit={(e) => { e.preventDefault(); onUmbenennen(aktiv.id, titel.trim() || aktiv.titel); setBearbeite(false); }}>
        <input aria-label="Titel" value={titel} onChange={(e) => setTitel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setBearbeite(false); }} autoFocus />
        <button type="submit">Speichern</button>
        <button type="button" className="text" onClick={() => setBearbeite(false)}>Abbrechen</button>
      </form>
    );
  }
  return (
    <div className="agent-kopf-zeile">
      <select className="agent-titel-wahl" aria-label="Unterhaltung" value={aktiv?.id ?? ''} onChange={(e) => (e.target.value === '' ? onNeu() : onWaehlen(Number(e.target.value)))}>
        <option value="">Neue Unterhaltung</option>
        {liste.map((u) => <option key={u.id} value={u.id}>{u.titel}</option>)}
      </select>
      <button type="button" className="icon" aria-label="Neue Unterhaltung" title="Neue Unterhaltung" onClick={onNeu} disabled={!aktiv}><Icon name="plus" /></button>
      {aktiv && (
        <Menue
          label="Unterhaltung verwalten"
          punkte={[
            { name: 'Umbenennen', onWahl: () => { setTitel(aktiv.titel); setBearbeite(true); } },
            { name: 'Löschen …', gefahr: true, onWahl: () => { if (window.confirm(`Unterhaltung „${aktiv.titel}“ samt Anhängen löschen?`)) onLoeschen(aktiv.id); } },
          ]}
        />
      )}
      <button type="button" className="icon" aria-label="Assistent schließen" title="Schließen (Alt+A)" onClick={onSchliessen}><Icon name="schliessen" /></button>
    </div>
  );
}
