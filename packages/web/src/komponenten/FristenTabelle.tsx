import type { FristArt } from '@buchhaltung/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { FristEintrag } from '../api/hooks';
import { datumDe, fristStatus, heuteIso, tageZwischen } from './anzeige';
import { StatusText } from './ui/Chip';

const schluessel = (f: FristEintrag) => `${f.art}-${f.zeitraum ?? ''}`;

/** Steuerjahre mit einer offenen Frist innerhalb dieser Tage (oder überfällig) sind aufgeklappt. */
const NAH_TAGE = 90;

export function FristenTabelle({ fristen, onSetzen }: { fristen: FristEintrag[]; onSetzen: (jahr: number, art: FristArt, erledigtAm: string | null) => Promise<void> }) {
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [umgeschaltet, setUmgeschaltet] = useState<Map<number, boolean>>(new Map());
  const heute = heuteIso();

  const setzen = async (jahr: number, art: FristArt, erledigtAm: string | null) => {
    if (laeuft) return;
    setFehler(null);
    setLaeuft(true);
    try {
      await onSetzen(jahr, art, erledigtAm);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Frist konnte nicht gespeichert werden');
    } finally {
      setLaeuft(false);
    }
  };

  if (fristen.length === 0) return <p className="leerzustand">Keine Fristen.</p>;
  const jahre = [...new Set(fristen.map((f) => f.jahr))].sort((a, b) => b - a);
  const offeneIn = (j: number) => fristen.filter((f) => f.jahr === j && !f.erledigtAm);
  const nah = (j: number) => offeneIn(j).some((f) => tageZwischen(heute, f.faelligAm) <= NAH_TAGE);
  const irgendeinNahes = jahre.some(nah);
  const ersterOffener = [...jahre].reverse().find((j) => offeneIn(j).length > 0);
  const aufgeklappt = (j: number) => umgeschaltet.get(j) ?? (nah(j) || (!irgendeinNahes && j === ersterOffener));

  return (
    <div className="fristen">
      {fehler && <StatusText ton="fehler">{fehler}</StatusText>}
      {jahre.map((j) => {
        const liste = fristen.filter((f) => f.jahr === j).sort((a, b) => Number(Boolean(a.erledigtAm)) - Number(Boolean(b.erledigtAm)) || a.faelligAm.localeCompare(b.faelligAm));
        const erledigt = liste.filter((f) => f.erledigtAm).length;
        const offen = aufgeklappt(j);
        return (
          <section key={j} className="karte ohne-rand-innen frist-jahr">
            <button type="button" className="frist-kopf" aria-expanded={offen} onClick={() => setUmgeschaltet(new Map(umgeschaltet).set(j, !offen))}>
              <span className="frist-titel">Steuerjahr {j}</span>
              <span className="leise">{erledigt === liste.length ? `alle ${liste.length} erledigt` : `${erledigt} von ${liste.length} erledigt`}</span>
              <span className="segmente frist-segmente" aria-hidden="true">
                {liste.map((f) => <span key={schluessel(f)} className={`segment segment-${f.erledigtAm ? 'erledigt' : fristStatus(f, heute).ton === 'fehler' ? 'fehler' : 'offen'}`} />)}
              </span>
            </button>
            {offen && (
              <div className="tabelle-rahmen">
                <table className="liste">
                  <tbody>
                    {liste.map((f) => {
                      const s = fristStatus(f, heute);
                      return (
                        <tr key={schluessel(f)} className={f.erledigtAm ? 'erledigt' : undefined}>
                          <td className="frist-haken">
                            {f.ziel ? null : (
                              <label className="frist-haken-ziel"><input type="checkbox" checked={Boolean(f.erledigtAm)} disabled={laeuft} aria-label={`${f.name} ${f.jahr} erledigt`} onChange={() => void setzen(f.jahr, f.art as FristArt, f.erledigtAm ? null : heuteIso())} /></label>
                            )}
                          </td>
                          <td>
                            <span className="frist-name">{f.name}</span>
                            <div className="leise klein">fällig {datumDe(f.faelligAm)}{f.hinweis ? ` · ${f.hinweis}` : ''}{f.notiz ? ` · ${f.notiz}` : ''}{f.ziel && <> · <Link to={f.ziel}>Zur Voranmeldung</Link></>}</div>
                          </td>
                          <td className="zahl"><StatusText ton={s.ton}>{s.text}</StatusText></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
