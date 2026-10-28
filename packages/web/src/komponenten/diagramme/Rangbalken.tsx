import { zahl } from '../anzeige';

export interface RangEintrag { schluessel: string; konto?: string; name: string; cent: number }

/** Horizontale Balken, sortiert übergeben; Länge relativ zum größten Wert, Betrag als Text daneben. */
export function Rangbalken({ eintraege, reihe }: { eintraege: RangEintrag[]; reihe: 'ertrag' | 'aufwand' }) {
  const max = Math.max(1, ...eintraege.map((e) => Math.abs(e.cent)));
  return (
    <ul className="rangbalken">
      {eintraege.map((e) => (
        <li key={e.schluessel}>
          <div className="rangbalken-kopf">
            <span>{e.konto && <span className="konto-nr">{e.konto}</span>}{e.name}</span>
            <strong>{zahl(e.cent)}</strong>
          </div>
          <div className="rangbalken-spur" aria-hidden="true">
            <div className={`rangbalken-wert reihe-${reihe}`} style={{ width: `${Math.round((Math.abs(e.cent) / max) * 1000) / 10}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
