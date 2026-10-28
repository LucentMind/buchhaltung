import { zahl } from './anzeige';

export interface VorschauZeile { konto: string; kontoName?: string; seite: 'soll' | 'haben'; betragCent: number; erzeugtDurchSteuer?: boolean }

/** Buchungszeilen als Soll/Haben-Tabelle mit Summen; Soll-Zeilen zuerst. */
export function BuchungsVorschau({ zeilen, kontoNamen }: { zeilen: VorschauZeile[]; kontoNamen?: Map<string, string> }) {
  const sortiert = [...zeilen].sort((a, b) => (a.seite === b.seite ? 0 : a.seite === 'soll' ? -1 : 1));
  const summe = (seite: 'soll' | 'haben') => zeilen.filter((z) => z.seite === seite).reduce((s, z) => s + z.betragCent, 0);
  return (
    <table className="vorschau">
      <thead><tr><th scope="col">Konto</th><th scope="col" className="zahl">Soll</th><th scope="col" className="zahl">Haben</th></tr></thead>
      <tbody>
        {sortiert.map((z, i) => (
          <tr key={`${z.konto}-${z.seite}-${i}`} className={z.erzeugtDurchSteuer ? 'automatisch' : undefined}>
            <td><span className="konto-nr">{z.konto}</span>{z.kontoName ?? kontoNamen?.get(z.konto) ?? ''}{z.erzeugtDurchSteuer && <span className="leise"> · automatisch</span>}</td>
            <td className="zahl">{z.seite === 'soll' ? zahl(z.betragCent) : ''}</td>
            <td className="zahl">{z.seite === 'haben' ? zahl(z.betragCent) : ''}</td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><th scope="row">Summe</th><td className="zahl">{zahl(summe('soll'))}</td><td className="zahl">{zahl(summe('haben'))}</td></tr></tfoot>
    </table>
  );
}
