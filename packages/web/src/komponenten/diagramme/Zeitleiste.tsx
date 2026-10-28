import { datumDe, datumKurz, tageZwischen, type Ton } from '../anzeige';
import { linear } from './skala';

export interface ZeitPunkt { datum: string; text: string; ton: Ton; anzahl: number }

const L = 12;
const R = 628;

/** Fristen auf einer Zeitachse mit Markierung „heute“; der überfällige Abschnitt ist rot hinterlegt. */
export function Zeitleiste({ punkte, heute, label }: { punkte: ZeitPunkt[]; heute: string; label: string }) {
  const daten = [...punkte.map((p) => p.datum), heute].sort();
  const erster = daten[0] ?? heute;
  const letzter = daten[daten.length - 1] ?? heute;
  const x = linear([0, Math.max(1, tageZwischen(erster, letzter))], [L, R]);
  const px = (d: string) => x(tageZwischen(erster, d));
  const ueberfaellig = punkte.some((p) => p.ton === 'fehler');
  return (
    <svg role="img" aria-label={label} viewBox="0 0 640 64" className="diagramm">
      <line x1={L} x2={R} y1={30} y2={30} className="zeit-achse" />
      {ueberfaellig && <rect x={L} y={26} width={Math.max(0, px(heute) - L)} height={8} rx={4} className="zeit-vergangen" />}
      <line x1={px(heute)} x2={px(heute)} y1={14} y2={46} className="zeit-heute" />
      <text x={px(heute)} y={10} textAnchor="middle" className="wertetext klein">heute</text>
      {punkte.map((p) => {
        const px0 = px(p.datum);
        const anker = px0 < 60 ? 'start' : px0 > 580 ? 'end' : 'middle';
        return (
          <g key={p.datum}>
            <circle cx={px0} cy={30} r={7} className={`zeit-punkt ton-${p.ton}`}><title>{datumDe(p.datum)}: {p.text}</title></circle>
            <text x={px0} y={58} textAnchor={anker} className="achsentext">{datumKurz(p.datum)}{p.anzahl > 1 ? ` ×${p.anzahl}` : ''}</text>
          </g>
        );
      })}
    </svg>
  );
}
