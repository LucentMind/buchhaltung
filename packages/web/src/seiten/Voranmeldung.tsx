import { formatEuro, type UstvaEinstellung, type UstvaZeitraum } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useUstva } from '../api/hooks';
import { datumDe, heuteIso } from '../komponenten/anzeige';
import { vorbelegungsUrl } from '../komponenten/buchungHelfer';
import { UstvaAbgleich } from '../komponenten/UstvaAbgleich';
import { UstvaEinstellungKarte } from '../komponenten/UstvaEinstellungKarte';
import { UstvaZeitraumDetail } from '../komponenten/UstvaZeitraumDetail';
import { Chip, StatusText } from '../komponenten/ui/Chip';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { USTVA_STATUS, standardZeitraum, svzVorbelegung } from '../komponenten/ustvaHelfer';
import { useJahr } from '../kontext/JahrKontext';

export function Voranmeldung() {
  const { jahr, setJahr } = useJahr();
  const [params, setParams] = useSearchParams();
  const ort = useLocation();
  const queryClient = useQueryClient();
  // Verweise aus den Fristen tragen ?jahr=; das globale Jahr folgt.
  // Der URL-Wert wird nur einmal übernommen, danach gilt wieder die globale Jahreswahl.
  const jahrParam = Number(params.get('jahr'));
  const uebernommen = useRef<number | null>(null);
  useEffect(() => {
    if (jahrParam < 2000 || jahrParam > 2100 || uebernommen.current === jahrParam) return;
    uebernommen.current = jahrParam;
    if (jahrParam !== jahr) setJahr(jahrParam);
  }, [jahrParam, jahr, setJahr]);
  const { data: u, isLoading, error } = useUstva(jahr);

  const speichern = async (e: UstvaEinstellung) => {
    await api(`/ustva/${jahr}/einstellung`, { method: 'PUT', json: e });
    await Promise.all(['ustva', 'fristen', 'elster', 'pruefungen'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  };

  if (isLoading) return <section><Seitenkopf bereich="Laufend" titel={`USt-Voranmeldung ${jahr}`} /><p>Lade …</p></section>;
  if (error || !u) return <section><Seitenkopf bereich="Laufend" titel={`USt-Voranmeldung ${jahr}`} /><p><StatusText ton="fehler">Voranmeldung konnte nicht geladen werden{error instanceof Error ? `: ${error.message}` : ''}.</StatusText></p></section>;

  const gewaehlt = params.get('zeitraum');
  const aktiv: UstvaZeitraum | null = u.zeitraeume.find((z) => z.zeitraum === gewaehlt)?.zeitraum ?? standardZeitraum(u.zeitraeume);
  const e = u.einstellung;
  const svz = e && e.zeitraum === 'monat' && e.dauerfrist && e.svzCent ? e.svzCent : null;

  return (
    <section>
      <Seitenkopf bereich="Laufend" titel={`USt-Voranmeldung ${jahr}`}>
        {svz !== null && <Link className="knopf sekundaer" to={vorbelegungsUrl(ort.pathname, ort.search, svzVorbelegung(jahr, svz, heuteIso()))}>Sondervorauszahlung buchen</Link>}
      </Seitenkopf>
      <UstvaEinstellungKarte key={`${jahr}-${e ? 'gespeichert' : 'vorgabe'}`} uebersicht={u} onSpeichern={speichern} />
      {e?.zeitraum === 'keine' && <p className="leise">Befreit: nur die Jahreserklärung abgeben (<Link to="/elster">ELSTER-Anleitung</Link>).</p>}
      {u.zeitraeume.length > 0 && (
        <div className="ustva-raster">
          <div className="karte ohne-rand-innen tabelle-rahmen">
            <table className="liste ustva-zeitraeume" aria-label="Zeiträume">
              <thead><tr><th>Zeitraum</th><th>fällig</th><th>Status</th><th className="zahl">Kz 83</th></tr></thead>
              <tbody>
                {u.zeitraeume.map((z) => (
                  <tr key={z.zeitraum} className={z.zeitraum === aktiv ? 'gewaehlt' : undefined}>
                    <td><button type="button" className="textknopf" aria-pressed={z.zeitraum === aktiv} onClick={() => setParams({ zeitraum: z.zeitraum })}>{z.name}</button></td>
                    <td>{datumDe(z.faelligAm)}</td>
                    <td><Chip ton={USTVA_STATUS[z.status].ton}>{USTVA_STATUS[z.status].text}</Chip>{z.version !== null && z.version > 1 && <span className="leise klein"> V{z.version}</span>}</td>
                    <td className="zahl">{formatEuro(z.kz83Cent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {aktiv && <UstvaZeitraumDetail key={`${jahr}-${aktiv}`} jahr={jahr} zeitraum={aktiv} />}
        </div>
      )}
      {u.abgleich && <UstvaAbgleich jahr={jahr} abgleich={u.abgleich} />}
    </section>
  );
}
