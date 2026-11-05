import { elsterSeiten, formatEuro, zeitraumName, type UstvaZeitraum } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { useUstvaZeitraum } from '../api/hooks';
import { datumDe, heuteIso } from './anzeige';
import { vorbelegungsUrl } from './buchungHelfer';
import { KopierWert } from './KopierWert';
import { Chip, StatusText } from './ui/Chip';
import { Feld, useFeldPruefung } from './ui/Feld';
import { datumFehler } from './ui/pruefHelfer';
import { USTVA_STATUS, zahlungVorbelegung } from './ustvaHelfer';

const AKTION = { eintragen: 'eintragen', pruefen: 'vergleichen', info: 'nicht in ELSTER' } as const;
const NEU_LADEN = ['ustva', 'fristen', 'pruefungen', 'elster', 'dashboard'];

export function UstvaZeitraumDetail({ jahr, zeitraum }: { jahr: number; zeitraum: UstvaZeitraum }) {
  const { data: d, isLoading, error } = useUstvaZeitraum(jahr, zeitraum);
  const queryClient = useQueryClient();
  const ort = useLocation();
  const [markieren, setMarkieren] = useState(false);
  const [datum, setDatum] = useState(heuteIso());
  const [notiz, setNotiz] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const p = useFeldPruefung({ datum: datumFehler(datum) ?? (datum > heuteIso() ? 'Das Datum liegt in der Zukunft' : undefined) });
  const neuLaden = () => Promise.all(NEU_LADEN.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

  if (isLoading) return <p>Lade …</p>;
  if (error || !d) return <p><StatusText ton="fehler">Voranmeldung konnte nicht geladen werden{error instanceof Error ? `: ${error.message}` : ''}.</StatusText></p>;
  const s = USTVA_STATUS[d.status];
  const letzte = d.abgaben.at(-1);
  const zahlung = zahlungVorbelegung(jahr, zeitraum, d.abgaben, d.hilfe.kz83Cent, heuteIso());

  const ausfuehren = async (aktion: () => Promise<unknown>) => {
    setFehler(null);
    try {
      await aktion();
      await neuLaden();
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Aktion fehlgeschlagen');
    }
  };
  const festhalten = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (!p.freigeben(ev.currentTarget)) return;
    if (letzte && !window.confirm(`Berichtigte Voranmeldung (Kz 10) übermittelt? Gespeichert wird Version ${letzte.version + 1}.`)) return;
    void ausfuehren(async () => {
      await api(`/ustva/${jahr}/${zeitraum}/abgaben`, { method: 'POST', json: { uebermitteltAm: datum, notiz } });
      setMarkieren(false);
      setNotiz('');
    });
  };
  const zuruecknehmen = () => {
    if (!letzte || !window.confirm(`Markierung Version ${letzte.version} vom ${datumDe(letzte.uebermitteltAm)} zurücknehmen?`)) return;
    void ausfuehren(() => api(`/ustva/${jahr}/${zeitraum}/abgaben/letzte`, { method: 'DELETE' }));
  };

  return (
    <section className="ustva-detail" aria-label={`Voranmeldung ${zeitraumName(zeitraum)} ${jahr}`}>
      <div className="karte-kopf">
        <h2>{zeitraumName(zeitraum)} {jahr}</h2>
        <span><Chip ton={s.ton}>{s.text}</Chip> <span className="leise klein">fällig {datumDe(d.faelligAm)}</span></span>
      </div>
      <p className="elster-einstieg">{d.hilfe.einstieg}</p>
      {d.hilfe.warnungen.map((w, i) => <p key={`${i}-${w}`}><StatusText ton="warnung">{w}</StatusText></p>)}

      {d.abweichungen.length > 0 && (
        <div className="karte ohne-rand-innen tabelle-rahmen">
          <table className="liste" aria-label="Abweichungen">
            <thead><tr><th>Kz</th><th>Bezeichnung</th><th className="zahl">übermittelt</th><th className="zahl">aktuell</th><th className="zahl">Differenz</th></tr></thead>
            <tbody>
              {d.abweichungen.map((a) => (
                <tr key={a.kennzahl}><td>{a.kennzahl}</td><td>{a.bezeichnung}</td><td className="zahl">{formatEuro(a.uebermitteltCent)}</td><td className="zahl">{formatEuro(a.aktuellCent)}</td><td className="zahl">{formatEuro(a.aktuellCent - a.uebermitteltCent)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="leise klein">Die Bücher haben sich nach der Übermittlung geändert. Berichtigte Voranmeldung in Mein ELSTER abgeben (Kz 10) und hier erneut markieren.</p>
        </div>
      )}

      {elsterSeiten(d.hilfe.felder).map((g) => (
        <div key={`${g.formular}-${g.seite}`} className="elster-seite">
          <h3>{g.seite}</h3>
          <div className="karte ohne-rand-innen tabelle-rahmen">
            <table className="elster-tabelle">
              <colgroup><col className="sp-zeile" /><col /><col className="sp-wert" /><col className="sp-aktion" /><col className="sp-herleitung" /></colgroup>
              <thead><tr><th>Kz</th><th>Bezeichnung</th><th>Wert</th><th>Aktion</th><th>Herleitung</th></tr></thead>
              <tbody>
                {g.felder.map((f) => (
                  <tr key={f.schluessel}>
                    <td>{f.kennzahl} {!f.geprueft && <span className="ungeprueft" title="Kennzahl nicht in Mein ELSTER geprüft; über die Bezeichnung suchen">ungeprüft</span>}</td>
                    <td>{f.bezeichnung}</td>
                    <td><KopierWert wert={f.copy} /></td>
                    <td><span className={`badge aktion-${f.aktion}`}>{AKTION[f.aktion]}</span></td>
                    <td className="leise klein">{f.herleitung}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <div className="aktionen ustva-aktionen">
        <a className="knopf sekundaer" href={`/api/exporte/ustva/${jahr}/${zeitraum}`} download>PDF</a>
        {zahlung && <Link className="knopf sekundaer" to={vorbelegungsUrl(ort.pathname, ort.search, zahlung)}>Zahlung buchen</Link>}
        {letzte && <button type="button" className="sekundaer" onClick={zuruecknehmen}>Markierung zurücknehmen</button>}
        {!markieren && <button type="button" disabled={d.status === 'laufend'} onClick={() => setMarkieren(true)}>{letzte ? 'Berichtigung übermittelt' : 'Als übermittelt markieren'}</button>}
      </div>
      {markieren && (
        <form className="maske ustva-markieren" aria-label="Übermittlung festhalten" noValidate onSubmit={festhalten}>
          <div className="maske-felder">
            <Feld pruefung={p} name="datum" label="Übermittelt am" className="sp-2"><input {...p.eingabe('datum')} type="date" value={datum} max={heuteIso()} onChange={(e) => setDatum(e.target.value)} /></Feld>
            <label className="sp-4">Notiz<input value={notiz} maxLength={200} placeholder="z. B. Transferticket" onChange={(e) => setNotiz(e.target.value)} /></label>
          </div>
          <div className="aktionen"><button type="button" className="sekundaer" onClick={() => { setMarkieren(false); p.zuruecksetzen(); }}>Abbrechen</button><button type="submit">Festhalten</button></div>
        </form>
      )}
      {fehler && <StatusText ton="fehler">{fehler}</StatusText>}
      {d.abgaben.length > 0 && (
        <ul className="leise klein ustva-abgaben">
          {d.abgaben.map((a) => <li key={a.version}>Version {a.version}{a.version > 1 ? ' (Berichtigung)' : ''}: übermittelt am {datumDe(a.uebermitteltAm)}, Kz 83 {formatEuro(a.kz83Cent)}{a.notiz ? ` · ${a.notiz}` : ''}</li>)}
        </ul>
      )}
      <p><small>{d.hilfe.hinweis}</small></p>
    </section>
  );
}
