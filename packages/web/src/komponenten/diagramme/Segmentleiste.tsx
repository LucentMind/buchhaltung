export type SegmentZustand = 'erledigt' | 'entfaellt' | 'offen' | 'fehler' | 'jetzt';

const TEXT: Record<SegmentZustand, string> = { erledigt: 'erledigt', entfaellt: 'entfällt', offen: 'offen', fehler: 'Fehler', jetzt: 'nächster Schritt' };
const REIHENFOLGE: SegmentZustand[] = ['erledigt', 'entfaellt', 'jetzt', 'offen', 'fehler'];

/** Fortschritt in gleich breiten Segmenten mit Legende der vorkommenden Zustände. */
export function Segmentleiste({ segmente, label }: { segmente: { name: string; zustand: SegmentZustand }[]; label: string }) {
  const vorhanden = REIHENFOLGE.filter((z) => segmente.some((s) => s.zustand === z));
  return (
    <div className="segmentleiste">
      <div role="img" aria-label={label} className="segmente">
        {segmente.map((s) => <div key={s.name} className={`segment segment-${s.zustand}`} title={`${s.name}: ${TEXT[s.zustand]}`} />)}
      </div>
      <ul className="legende">
        {vorhanden.map((z) => <li key={z}><i className={`segment-${z}`} aria-hidden="true" />{TEXT[z]}</li>)}
      </ul>
    </div>
  );
}
