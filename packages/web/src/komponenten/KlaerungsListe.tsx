import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import { useKlaerung } from '../api/hooks';
import { datumDe, STEUER_KURZ, zahl } from './anzeige';
import { StatusText } from './ui/Chip';
import type { SteuerschluesselCode } from '@buchhaltung/shared';

/** Offene Klärungsfälle aus Bank-Import und Migration; nachbuchen über „Buchen“, dann hier erledigen. */
export function KlaerungsListe() {
  const { data: klaerungen = [] } = useKlaerung();
  const [fehler, setFehler] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const erledigen = async (id: number) => {
    setFehler(null);
    try {
      await api(`/klaerung/${id}/erledigt`, { method: 'PUT' });
      await Promise.all(['klaerung', 'dashboard'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Aktion fehlgeschlagen');
    }
  };
  return (
    <section className="karte ohne-rand-innen">
      <div className="karte-kopf innen"><h2>Klärungsliste</h2><span className="leise">{klaerungen.length} offen</span></div>
      {fehler && <p className="innen-text"><StatusText ton="fehler">{fehler}</StatusText></p>}
      {klaerungen.length === 0 ? <p className="leise innen-text">Nichts offen.</p> : (
        <div className="tabelle-rahmen">
          <table className="liste">
            <tbody>
              {klaerungen.map((k) => (
                <tr key={k.id}>
                  <td className="zahl links">{k.datum ? datumDe(k.datum) : '–'}</td>
                  <td>{k.text}{k.hinweis && <div className="leise klein">{k.hinweis}</div>}</td>
                  <td className="leise">{k.vorschlagKonto ? <><span className="mono">{k.vorschlagKonto} an {k.vorschlagGegenkonto}</span>{k.vorschlagSteuerschluessel && ` · ${STEUER_KURZ[k.vorschlagSteuerschluessel as SteuerschluesselCode] ?? k.vorschlagSteuerschluessel}`}</> : 'kein Vorschlag'}</td>
                  <td className="zahl">{k.betragCent !== null ? zahl(k.betragCent) : '–'}</td>
                  <td className="zahl"><button type="button" className="sekundaer" aria-label={`Klärung ${k.text} erledigt`} onClick={() => erledigen(k.id)}>erledigt</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="leise klein innen-text">Klärungsfälle über „Buchen“ im passenden Jahr nachbuchen und dann hier als erledigt markieren.</p>
    </section>
  );
}
