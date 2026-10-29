import { formatEuro } from '@buchhaltung/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useOffenePosten } from '../api/rechnungen';
import { datumDe } from '../komponenten/anzeige';
import { MahnDialog } from '../komponenten/rechnung/MahnDialog';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';

export function OffenePosten() {
  const [params] = useSearchParams();
  const [stichtag, setStichtag] = useState('');
  const [nurUeberfaellig, setNurUeberfaellig] = useState(() => params.get('ueberfaellig') === '1');
  const [mahnen, setMahnen] = useState<number | null>(null);
  const { data: posten = [] } = useOffenePosten(stichtag || undefined, nurUeberfaellig);
  const summe = posten.reduce((s, p) => s + p.offenCent, 0);
  const csv = `/api/offene-posten.csv?${new URLSearchParams({ ...(stichtag ? { stichtag } : {}), ...(nurUeberfaellig ? { ueberfaellig: '1' } : {}) })}`;
  return (
    <section className="seite-stapel">
      <Seitenkopf bereich="Laufend" titel="Offene Posten">
        <a className="knopf sekundaer" href={csv} download>CSV</a>
      </Seitenkopf>
      <div className="filterleiste">
        <label>Stichtag <input type="date" value={stichtag} onChange={(e) => setStichtag(e.target.value)} /></label>
        <label className="schalter"><input type="checkbox" checked={nurUeberfaellig} onChange={(e) => setNurUeberfaellig(e.target.checked)} />nur überfällige</label>
      </div>
      <div className="karte ohne-rand-innen tabelle-rahmen">
        <table className="liste">
          <thead><tr><th>Nummer</th><th>Kunde</th><th>Datum</th><th>Fällig am</th><th className="zahl">Betrag</th><th className="zahl">Offen</th><th className="zahl">Tage überfällig</th><th className="zahl">Mahnstufe</th><th><span className="unsichtbar">Aktionen</span></th></tr></thead>
          <tbody>
            {posten.map((p) => (
              <tr key={`${p.rechnungId ?? 'g'}-${p.kundeId}`}>
                <td>{p.nummer ?? 'Guthaben'}</td>
                <td>{p.kundeName}</td>
                <td>{p.rechnungsdatum ? datumDe(p.rechnungsdatum) : ''}</td>
                <td>{p.faelligAm ? datumDe(p.faelligAm) : ''}</td>
                <td className="zahl">{p.bruttoCent ? formatEuro(p.bruttoCent) : ''}</td>
                <td className="zahl">{formatEuro(p.offenCent)}</td>
                <td className="zahl">{p.ueberfaelligTage || ''}</td>
                <td className="zahl">{p.mahnstufe || ''}</td>
                <td className="zahl">{p.rechnungId !== null && p.ueberfaelligTage > 0 && <button type="button" className="sekundaer" onClick={() => setMahnen(p.rechnungId)}>Mahnen …</button>}</td>
              </tr>
            ))}
            {posten.length === 0 && <tr><td colSpan={9} className="leise">Keine offenen Posten.</td></tr>}
          </tbody>
        </table>
      </div>
      <p><strong>Summe: {formatEuro(summe)}</strong></p>
      {mahnen !== null && <MahnDialog rechnungId={mahnen} onFertig={() => setMahnen(null)} />}
    </section>
  );
}
