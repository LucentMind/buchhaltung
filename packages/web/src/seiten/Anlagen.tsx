import type { Anlage, AnlageEingabe } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { ApiFehler, api } from '../api/client';
import { useAfaPlan, useAnlagen, useKonten } from '../api/hooks';
import { PROJEKT_AUSWERTUNG_KEYS, projekteApi, useProjekte } from '../api/projekte';
import { ProjektOptionen, projektWert } from '../komponenten/projekte/ProjektWahl';
import { AnlageFormular } from '../komponenten/AnlageFormular';
import { datumDe, zahl } from '../komponenten/anzeige';
import { StatusText } from '../komponenten/ui/Chip';
import { Menue } from '../komponenten/ui/Menue';
import { Schublade } from '../komponenten/ui/Schublade';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useJahr } from '../kontext/JahrKontext';
import { useMitSperrpruefung } from '../kontext/SperrKontext';

const KEYS = ['anlagen', 'afa-plan', 'anlagenspiegel', 'abschluss', 'pruefungen', 'dashboard'];

export function Anlagen() {
  const { jahr } = useJahr();
  const { data: anlagen = [], isLoading } = useAnlagen();
  const { data: konten = [] } = useKonten(true);
  const { data: projekte = [] } = useProjekte();
  const [bearbeitet, setBearbeitet] = useState<Anlage | null>(null);
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const { data: plan = [] } = useAfaPlan(gewaehlt, jahr + 3);
  const [fehler, setFehler] = useState<string | null>(null);
  const [schublade, setSchublade] = useState(false);
  const schliessen = useCallback(() => {
    setSchublade(false);
    setBearbeitet(null);
  }, []);
  const queryClient = useQueryClient();
  const mitSperrpruefung = useMitSperrpruefung();
  const aktualisieren = () => Promise.all(KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

  const meldeFehler = (e: unknown) => {
    if (e instanceof ApiFehler && (e.code === 'JAHR_GESPERRT' || e.code === 'DIALOG_OFFEN')) return;
    setFehler(e instanceof Error ? e.message : 'Aktion fehlgeschlagen');
  };

  const projektSetzen = async (a: Anlage, projektId: number | null) => {
    setFehler(null);
    try {
      await projekteApi.anlageProjekt(a.id, projektId);
      await Promise.all([aktualisieren(), ...[...PROJEKT_AUSWERTUNG_KEYS, 'buchungen'].map((k) => queryClient.invalidateQueries({ queryKey: [k] }))]);
    } catch (e) {
      meldeFehler(e);
    }
  };

  const speichern = async (e: AnlageEingabe) => {
    await mitSperrpruefung(() => (bearbeitet ? api(`/anlagen/${bearbeitet.id}`, { method: 'PUT', json: e }) : api('/anlagen', { method: 'POST', json: e })));
    setBearbeitet(null);
    setSchublade(false);
    await aktualisieren();
  };

  const loeschen = async (a: Anlage) => {
    if (!window.confirm(`Anlage „${a.bezeichnung}“ löschen? Bereits gebuchte AfA bleibt bestehen.`)) return;
    setFehler(null);
    try {
      await mitSperrpruefung(() => api(`/anlagen/${a.id}`, { method: 'DELETE' }));
      if (gewaehlt === a.id) setGewaehlt(null);
      await aktualisieren();
    } catch (e) {
      meldeFehler(e);
    }
  };

  return (
    <section className="seite-stapel">
      <Seitenkopf bereich="Bücher" titel="Anlagen">
        <button type="button" onClick={() => { setBearbeitet(null); setSchublade(true); }}>Anlage anlegen</button>
      </Seitenkopf>
      {fehler && <StatusText ton="fehler">{fehler}</StatusText>}
      {isLoading ? <p>Lade …</p> : anlagen.length === 0 ? (
        <p className="leerzustand">Noch keine Anlagen. Altanlagen aus dem Excel-Archiv sind zum 31.12.2024 vollständig abgeschrieben und können mit Buchwert 0 nachgetragen werden.</p>
      ) : (
        <div className="karte ohne-rand-innen tabelle-rahmen">
          <table>
            <thead><tr><th scope="col">Bezeichnung</th><th scope="col">Konto</th><th scope="col">Anschaffung</th><th scope="col" className="zahl">AK netto</th><th scope="col">Nutzung</th><th scope="col">Abgang</th>{projekte.length > 0 && <th scope="col">Projekt</th>}<th scope="col"><span className="unsichtbar">Aktionen</span></th></tr></thead>
            <tbody>
              {anlagen.map((a) => (
                <tr key={a.id} className={gewaehlt === a.id ? 'gewaehlt' : undefined}>
                  <td><button type="button" className="zeilen-knopf" aria-pressed={gewaehlt === a.id} onClick={() => setGewaehlt(gewaehlt === a.id ? null : a.id)}>{a.bezeichnung}</button></td>
                  <td><span className="konto-nr">{a.konto}</span>{a.kontoName}</td>
                  <td>{datumDe(a.anschaffungDatum)}</td>
                  <td className="zahl">{zahl(a.anschaffungCent)}</td>
                  <td>{a.methode === 'linear' ? `${a.nutzungsdauerMonate} Monate linear` : 'GWG'}</td>
                  <td>{a.abgangDatum ? datumDe(a.abgangDatum) : '–'}</td>
                  {projekte.length > 0 && (
                    <td>
                      <select aria-label={`Projekt ${a.bezeichnung}`} value={a.projektId ?? ''} onChange={(e) => void projektSetzen(a, projektWert(e.target.value))}>
                        <ProjektOptionen projekte={projekte} aktuell={a.projektId} />
                      </select>
                    </td>
                  )}
                  <td className="zahl">
                    <Menue label={`Aktionen für ${a.bezeichnung}`} punkte={[
                      { name: 'AfA-Plan', onWahl: () => setGewaehlt(a.id) },
                      { name: 'Bearbeiten', onWahl: () => { setBearbeitet(a); setSchublade(true); } },
                      { name: 'Löschen …', onWahl: () => void loeschen(a), gefahr: true },
                    ]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Schublade titel={bearbeitet ? `Anlage „${bearbeitet.bezeichnung}“ bearbeiten` : 'Anlage anlegen'} offen={schublade} onSchliessen={schliessen}>
        <AnlageFormular key={bearbeitet?.id ?? 'neu'} konten={konten} jahr={jahr} vorlage={bearbeitet ?? undefined} onSpeichern={speichern} onAbbrechen={schliessen} />
      </Schublade>
      {gewaehlt !== null && plan.length > 0 && (
        <section className="karte ohne-rand-innen">
          <div className="karte-kopf innen"><h2>AfA-Plan: {anlagen.find((a) => a.id === gewaehlt)?.bezeichnung}</h2></div>
          <table>
            <thead><tr><th>Jahr</th><th>Monate</th><th className="zahl">Buchwert 01.01.</th><th className="zahl">AfA</th><th className="zahl">Buchwert 31.12.</th></tr></thead>
            <tbody>
              {plan.map((j) => (
                <tr key={j.jahr}><td>{j.jahr}</td><td>{j.monate}</td><td className="zahl">{zahl(j.buchwertBeginnCent)}</td><td className="zahl">{zahl(j.afaCent)}</td><td className="zahl">{zahl(j.buchwertEndeCent)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </section>
  );
}
