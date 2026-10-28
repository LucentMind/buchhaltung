import type { FreigabeAntwort } from '@buchhaltung/shared';
import { useState } from 'react';
import { Icon } from '../shell/Icon';
import type { VerlaufEintrag } from './verlaufHelfer';

type Eintrag = Extract<VerlaufEintrag, { typ: 'rueckfrage' }>;

export function RueckfrageKarte({ eintrag, onAntwort }: { eintrag: Eintrag; onAntwort: (a: FreigabeAntwort) => void | Promise<void> }) {
  const [sendet, setSendet] = useState(false);
  const [auswahl, setAuswahl] = useState<Record<string, string[]>>({});
  const [frei, setFrei] = useState<Record<string, string>>({});
  const antwortFuer = (frage: string) => (frei[frage]?.trim() ? frei[frage]!.trim() : (auswahl[frage] ?? []).join(', '));
  const vollstaendig = eintrag.fragen.every((f) => antwortFuer(f.question) !== '');
  const umschalten = (f: Eintrag['fragen'][number], label: string) => {
    setAuswahl((a) => {
      const alt = a[f.question] ?? [];
      const neu = f.multiSelect ? (alt.includes(label) ? alt.filter((x) => x !== label) : [...alt, label]) : [label];
      return { ...a, [f.question]: neu };
    });
  };
  const senden = async () => {
    setSendet(true);
    try { await onAntwort({ entscheidung: 'antworten', antworten: Object.fromEntries(eintrag.fragen.map((f) => [f.question, antwortFuer(f.question)])) }); } finally { setSendet(false); }
  };
  return (
    <section className={`agent-karte rueckfrage ${eintrag.ergebnis ? 'erledigt' : 'offen'}`} aria-label="Rückfrage">
      <div className="agent-karte-kopf">
        <Icon name="assistent" groesse={16} />
        <strong>Rückfrage</strong>
        {eintrag.ergebnis ? <span className={`chip ${eintrag.ergebnis === 'beantwortet' ? 'chip-ok' : ''}`}>{eintrag.ergebnis}</span> : <span className="chip chip-akzent">Antwort nötig</span>}
      </div>
      <div className="agent-karte-inhalt">
      {eintrag.fragen.map((f, fi) => (
        <fieldset key={f.question} disabled={eintrag.ergebnis !== null}>
          <legend>{f.question}</legend>
          {f.options.map((o) => (
            <label key={o.label} className="agent-option">
              <input type={f.multiSelect ? 'checkbox' : 'radio'} name={`${eintrag.anfrageId}-${fi}`} aria-label={o.label} checked={(auswahl[f.question] ?? []).includes(o.label)} onChange={() => umschalten(f, o.label)} />
              <span><strong>{o.label}</strong>{o.description && <small> {o.description}</small>}</span>
            </label>
          ))}
          <input className="agent-frei" placeholder="Sonstiges …" value={frei[f.question] ?? ''} onChange={(e) => setFrei({ ...frei, [f.question]: e.target.value })} />
        </fieldset>
      ))}
      </div>
      {!eintrag.ergebnis && (
        <div className="aktionen">
          <button type="button" disabled={!vollstaendig || sendet} onClick={() => void senden()}>Antworten</button>
        </div>
      )}
    </section>
  );
}
