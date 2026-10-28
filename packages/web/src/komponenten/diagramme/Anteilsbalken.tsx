import { zahl } from '../anzeige';

export interface Anteil { name: string; cent: number; ton: 1 | 2 | 3 | 4 }

const KLEIN = 0.15;

/** Je Zeile ein gestapelter Balken der positiven Anteile; Anteile unter 15 % stehen in der Legende. */
export function Anteilsbalken({ zeilen, label }: { zeilen: { name: string; teile: Anteil[] }[]; label: string }) {
  const summe = (teile: Anteil[]) => teile.reduce((s, t) => s + Math.max(0, t.cent), 0) || 1;
  const klein = zeilen.flatMap((z) => z.teile.filter((t) => t.cent > 0 && t.cent / summe(z.teile) < KLEIN));
  return (
    <div role="img" aria-label={label} className="anteilsbalken">
      {zeilen.map((z) => (
        <div key={z.name} className="anteil-zeile">
          <span className="anteil-name">{z.name}</span>
          <div className="anteil-spur">
            {z.teile.filter((t) => t.cent > 0).map((t) => (
              <div key={t.name} className={`anteil-teil ton-${t.ton}`} style={{ flexGrow: t.cent }} title={`${t.name}: ${zahl(t.cent)} €`}>
                {t.cent / summe(z.teile) >= KLEIN && <span>{t.name} {zahl(t.cent)}</span>}
              </div>
            ))}
          </div>
        </div>
      ))}
      {klein.length > 0 && (
        <ul className="anteil-legende">
          {klein.map((t) => <li key={t.name}><i className={`ton-${t.ton}`} aria-hidden="true" />{t.name} {zahl(t.cent)}</li>)}
        </ul>
      )}
    </div>
  );
}
