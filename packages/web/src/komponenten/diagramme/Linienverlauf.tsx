import { zahl } from '../anzeige';
import { achsenText, achsenwerte, linear } from './skala';

export interface LinienPunkt { x: string; cent: number; titel: string }

const B = 640;
const H = 230;
const L = 56;
const R = 624;
const O = 16;
const U = 196;

/** Eine Reihe als Linie mit Fläche; jeder Punkt hat einen Titel (Tooltip) und eine große Trefferfläche. */
export function Linienverlauf({ punkte, label, markierung }: { punkte: LinienPunkt[]; label: string; markierung?: { index: number; text: string } }) {
  const werte = punkte.map((p) => p.cent);
  const ticks = achsenwerte(Math.min(0, ...werte), Math.max(0, ...werte));
  const y = linear([ticks[0] ?? 0, ticks[ticks.length - 1] ?? 1], [U, O]);
  const x = (i: number) => (punkte.length <= 1 ? (L + R) / 2 : L + (i * (R - L)) / (punkte.length - 1));
  const linie = punkte.map((p, i) => `${x(i).toFixed(1)},${y(p.cent).toFixed(1)}`).join(' ');
  const basis = y(Math.max(0, ticks[0] ?? 0)).toFixed(1);
  const flaeche = punkte.length > 1 ? `${x(0).toFixed(1)},${basis} ${linie} ${x(punkte.length - 1).toFixed(1)},${basis}` : '';
  const letzter = punkte[punkte.length - 1];
  const markiert = markierung ? punkte[markierung.index] : undefined;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${B} ${H}`} className="diagramm">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={R} y1={y(t)} y2={y(t)} className={t === 0 ? 'achse' : 'raster'} />
          <text x={L - 8} y={y(t) + 4} textAnchor="end" className="achsentext">{achsenText(t)}</text>
        </g>
      ))}
      {flaeche && <polygon points={flaeche} className="linie-flaeche" />}
      <polyline points={linie} className="linie" />
      {punkte.map((p, i) => (
        <g key={`${p.x}-${i}`}>
          <circle cx={x(i)} cy={y(p.cent)} r={i === punkte.length - 1 ? 5 : 4} className="linie-punkt" />
          <circle cx={x(i)} cy={y(p.cent)} r={14} className="treffer"><title>{p.titel}</title></circle>
          <text x={x(i)} y={H - 14} textAnchor="middle" className="achsentext">{p.x}</text>
        </g>
      ))}
      {letzter && <text x={x(punkte.length - 1) - 8} y={y(letzter.cent) - 12} textAnchor="end" className="wertetext">{zahl(letzter.cent)}</text>}
      {markierung && markiert && <text x={x(markierung.index) + 8} y={Math.max(12, y(markiert.cent) - 8)} className="notiztext">{markierung.text}</text>}
    </svg>
  );
}
