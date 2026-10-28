import { zahl } from '../anzeige';
import { achsenText, achsenwerte, linear, wasserfallBalken, type WasserfallSchritt } from './skala';

const B = 640;
const H = 250;
const L = 60;
const R = 630;
const O = 30;
const U = 220;

const beschriftung = (art: WasserfallSchritt['art'], cent: number) => (art !== 'summe' && cent > 0 ? `+${zahl(cent)}` : zahl(cent));

/** Weg von einem Startwert über Zu- und Abgänge zu einer Summe (z. B. Umsatz → Ergebnis). */
export function Wasserfall({ schritte, label }: { schritte: WasserfallSchritt[]; label: string }) {
  const balken = wasserfallBalken(schritte);
  const ticks = achsenwerte(Math.min(0, ...balken.map((b) => Math.min(b.von, b.bis))), Math.max(0, ...balken.map((b) => Math.max(b.von, b.bis))));
  const y = linear([ticks[0] ?? 0, ticks[ticks.length - 1] ?? 1], [U, O]);
  const slot = (R - L) / Math.max(1, balken.length);
  const breite = Math.min(90, slot * 0.64);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${B} ${H + 22}`} className="diagramm">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={R} y1={y(t)} y2={y(t)} className={t === 0 ? 'achse' : 'raster'} />
          <text x={L - 8} y={y(t) + 4} textAnchor="end" className="achsentext">{achsenText(t)}</text>
        </g>
      ))}
      {balken.map((b, i) => {
        const x = L + i * slot + (slot - breite) / 2;
        const oben = y(Math.max(b.von, b.bis));
        const unten = y(Math.min(b.von, b.bis));
        const klasse = b.art === 'summe' ? 'reihe-neutral' : b.cent >= 0 ? 'reihe-ertrag' : 'reihe-aufwand';
        const naechster = balken[i + 1];
        const textY = b.art === 'summe' && b.bis < 0 ? unten + 16 : oben - 8;
        return (
          <g key={`${b.name}-${i}`}>
            <rect x={x} y={oben} width={breite} height={Math.max(1, unten - oben)} rx={4} className={klasse}>
              <title>{b.name}: {zahl(b.cent)} €</title>
            </rect>
            {naechster && <line x1={x + breite} x2={x + slot} y1={y(b.bis)} y2={y(b.bis)} className="verbinder" />}
            <text x={x + breite / 2} y={textY} textAnchor="middle" className="wertetext">{beschriftung(b.art, b.cent)}</text>
            <text x={x + breite / 2} y={H + 16} textAnchor="middle" className="achsentext gross">{b.name}</text>
          </g>
        );
      })}
    </svg>
  );
}
