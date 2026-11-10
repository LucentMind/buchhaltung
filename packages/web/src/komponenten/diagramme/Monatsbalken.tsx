// packages/web/src/komponenten/diagramme/Monatsbalken.tsx
import type { ProjektMonat } from '@buchhaltung/shared';
import { MONATE, zahl } from '../anzeige';
import { achsenText, achsenwerte, linear } from './skala';

const B = 640;
const H = 240;
const L = 56;
const R = 624;
const O = 16;
const U = 206;

/** Einnahmen (nach oben) und Ausgaben inkl. Gemeinkosten (nach unten) je Monat, dazu das kumulierte Ergebnis als Linie. */
export function Monatsbalken({ monate, label }: { monate: ProjektMonat[]; label: string }) {
  const ausgaben = (m: ProjektMonat) => m.ausgabenCent - m.umlageCent;
  const werte = monate.flatMap((m) => [m.einnahmenCent, -ausgaben(m), m.kumuliertCent]);
  const ticks = achsenwerte(Math.min(0, ...werte), Math.max(0, ...werte));
  const y = linear([ticks[0] ?? 0, ticks[ticks.length - 1] ?? 1], [U, O]);
  const breite = (R - L) / Math.max(1, monate.length);
  const balken = Math.min(14, breite / 3);
  const mitte = (i: number) => L + breite * (i + 0.5);
  const monatsname = (m: string) => MONATE[Number(m.slice(5, 7)) - 1] ?? m;
  const linie = monate.map((m, i) => `${mitte(i).toFixed(1)},${y(m.kumuliertCent).toFixed(1)}`).join(' ');
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${B} ${H}`} className="diagramm">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={R} y1={y(t)} y2={y(t)} className={t === 0 ? 'achse' : 'raster'} />
          <text x={L - 8} y={y(t) + 4} textAnchor="end" className="achsentext">{achsenText(t)}</text>
        </g>
      ))}
      {monate.map((m, i) => (
        <g key={m.monat}>
          <rect x={mitte(i) - balken - 1} y={y(m.einnahmenCent)} width={balken} height={Math.max(0, y(0) - y(m.einnahmenCent))} className="reihe-ertrag" />
          <rect x={mitte(i) + 1} y={y(0)} width={balken} height={Math.max(0, y(-ausgaben(m)) - y(0))} className="reihe-aufwand" />
          <rect x={mitte(i) - breite / 2} y={O} width={breite} height={U - O} className="treffer">
            <title>{`${monatsname(m.monat)}: Einnahmen ${zahl(m.einnahmenCent)}, Ausgaben ${zahl(ausgaben(m))}, Ergebnis ${zahl(m.ergebnisCent)}, kumuliert ${zahl(m.kumuliertCent)}`}</title>
          </rect>
          <text x={mitte(i)} y={H - 14} textAnchor="middle" className="achsentext">{monatsname(m.monat)}</text>
        </g>
      ))}
      <polyline points={linie} className="linie" />
    </svg>
  );
}
