import { REVISIONS_STATUS_ARTEN, REVISIONS_STATUS_NAMEN, type FristArt, type RevisionsStatus } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiFehler, api } from '../api/client';
import { useEbilanzPruefung, useExportDateien, useFristen, useGeschaeftsjahre } from '../api/hooks';
import { datumDe } from '../komponenten/anzeige';
import { FristenTabelle } from '../komponenten/FristenTabelle';
import { Icon } from '../komponenten/shell/Icon';
import { StatusText } from '../komponenten/ui/Chip';
import { Seitenkopf } from '../komponenten/ui/Seitenkopf';
import { useJahr } from '../kontext/JahrKontext';

export function Exporte() {
  const { jahr } = useJahr();
  const { data: pruefung, isLoading, isError, error } = useEbilanzPruefung(jahr);
  const { data: dateien = [], isError: dateienFehler, error: dateienError } = useExportDateien();
  const { data: fristen = [], isError: fristenFehler, error: fristenError } = useFristen();
  const { data: jahre = [] } = useGeschaeftsjahre();
  const [meldung, setMeldung] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [revision, setRevision] = useState<RevisionsStatus>('E');
  const queryClient = useQueryClient();
  const neuLaden = () => Promise.all(['exporte', 'ebilanz', 'fristen', 'geschaeftsjahre'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

  const erzeugen = async (pfad: string, json?: unknown) => {
    setMeldung(null);
    setLaeuft(true);
    try {
      const r = await api<{ dateien: string[] }>(pfad, { method: 'POST', json });
      setMeldung(`Erzeugt: ${r.dateien.join(', ')}`);
      await neuLaden();
    } catch (e) {
      const pruefungFehler = e instanceof ApiFehler && e.code === 'EBILANZ_PRUEFUNG';
      setMeldung(pruefungFehler ? 'Die Prüfung hat Fehler gefunden; siehe Liste in der E-Bilanz-Karte.' : e instanceof Error ? e.message : 'Export fehlgeschlagen');
      // Die Liste zeigte noch den alten Stand; mit den Prüffehlern neu laden.
      if (pruefungFehler) await neuLaden().catch(() => undefined);
    } finally {
      setLaeuft(false);
    }
  };

  const fristSetzen = async (j: number, art: FristArt, erledigtAm: string | null) => {
    setMeldung(null);
    try {
      await api(`/fristen/${j}/${art}`, { method: 'PUT', json: { erledigtAm, notiz: '' } });
      await queryClient.invalidateQueries({ queryKey: ['fristen'] });
    } catch (e) {
      setMeldung(`Frist konnte nicht gespeichert werden: ${e instanceof Error ? e.message : 'unbekannter Fehler'}`);
    }
  };

  const gj = jahre.find((j) => j.jahr === jahr);
  const ebilanzFrist = fristen.find((f) => f.jahr === jahr && f.art === 'ebilanz');
  const xbrl = dateien.find((d) => d.name === `ebilanz-${jahr}.xbrl`);

  return (
    <section>
      <Seitenkopf bereich="Jahresabschluss" titel="Fristen & Exporte" />
      {meldung && <p className="meldung" role="status">{meldung}</p>}
      <div className="zeile oben">
        <div className="spalte breit">
          {fristenFehler
            ? <StatusText ton="fehler">Fristen konnten nicht geladen werden: {fristenError instanceof Error ? fristenError.message : 'unbekannter Fehler'}</StatusText>
            : <FristenTabelle fristen={fristen} onSetzen={fristSetzen} />}
        </div>
        <div className="spalte">
          <section className="karte">
            <div className="karte-kopf"><h2>E-Bilanz {jahr} für eBilanz-Online</h2></div>
            {isError ? (
              <p><StatusText ton="fehler">Für {jahr} gibt es noch kein Geschäftsjahr oder die Prüfung ist fehlgeschlagen: {error instanceof Error ? error.message : 'unbekannter Fehler'}</StatusText></p>
            ) : isLoading || !pruefung ? <p>Lade …</p> : (
              <>
                <ul className="checkliste">
                  <li className="ok"><Icon name="ok" groesse={15} />Taxonomie {pruefung.version}, Status {pruefung.status === 'E' ? 'endgültig' : 'vorläufig'}</li>
                  {pruefung.fehler.length === 0
                    ? <li className="ok"><Icon name="ok" groesse={15} />Prüfung ohne Fehler, {pruefung.konten.length} Konten mit Saldo</li>
                    : pruefung.fehler.map((f, i) => (
                      <li key={i} className="fehler-punkt"><Icon name="fehler" groesse={15} /><span>{f.text} {f.code === 'ZUORDNUNG' && <Link to="/einstellungen?bereich=ebilanz">zur Zuordnung</Link>}{f.code === 'STAMMDATEN' && <Link to="/einstellungen?bereich=firma">zu den Stammdaten</Link>}</span></li>
                    ))}
                  {pruefung.warnungen.map((w, i) => <li key={`w${i}`} className="warnung-punkt"><Icon name="warnung" groesse={15} />{w}</li>)}
                  <li className={gj?.ebilanzExportiertAm ? 'ok' : 'offen'}>
                    {gj?.ebilanzExportiertAm ? <Icon name="ok" groesse={15} /> : <span className="kreis" aria-hidden="true" />}
                    {gj?.ebilanzExportiertAm ? `XBRL erzeugt ${new Date(gj.ebilanzExportiertAm).toLocaleString('de-DE')}` : 'XBRL noch nicht erzeugt'}
                  </li>
                  <li className={ebilanzFrist?.erledigtAm ? 'ok' : 'offen'}>
                    {ebilanzFrist?.erledigtAm ? <Icon name="ok" groesse={15} /> : <span className="kreis" aria-hidden="true" />}
                    {ebilanzFrist?.erledigtAm ? `übermittelt (Frist erledigt ${datumDe(ebilanzFrist.erledigtAm)})` : 'in eBilanz-Online übermittelt (Frist links abhaken)'}
                  </li>
                </ul>
                <label>Kennung der Übermittlung{' '}
                  <select value={revision} onChange={(e) => setRevision(e.target.value as RevisionsStatus)}>
                    {REVISIONS_STATUS_ARTEN.map((r) => <option key={r} value={r}>{REVISIONS_STATUS_NAMEN[r]}</option>)}
                  </select>
                </label>
                {gj?.ebilanzExportiertAm && (
                  <p className="hinweis">Für {jahr} wurde bereits am {new Date(gj.ebilanzExportiertAm).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })} eine E-Bilanz erzeugt. Ist sie schon übermittelt und wird sie nach einer Korrektur erneut eingereicht (§ 153 AO), „berichtigt“ wählen.</p>
                )}
                <div className="aktionen">
                  <button type="button" disabled={laeuft || pruefung.fehler.length > 0} onClick={() => erzeugen(`/exporte/ebilanz/${jahr}`, { revisionStatus: revision })}>XBRL-Datei erzeugen</button>
                  <button type="button" className="sekundaer" disabled={laeuft} onClick={() => erzeugen(`/exporte/kontensalden/${jahr}`)}>Kontensalden (XLSX/CSV) erzeugen</button>
                  {xbrl && <a className="knopf sekundaer" href={`/api/exporte/dateien/${encodeURIComponent(xbrl.name)}`} download>{xbrl.name} laden</a>}
                </div>
                <details className="rechenweg"><summary>So geht es in eBilanz-Online</summary><p>Neuen Vorgang anlegen, XBRL importieren oder „Kontensalden für Zuordnung“ mit der Excel-Datei wählen, dort validieren und übermitteln. Danach die Frist E-Bilanz abhaken.</p></details>
              </>
            )}
          </section>
          <section className="karte">
            <div className="karte-kopf"><h2>Projekte {jahr}</h2></div>
            <p className="leise">Ergebnis je Projekt mit Umlage der Gemeinkosten.</p>
            <div className="aktionen">
              <a className="knopf sekundaer" href={`/api/exporte/projekte/pdf?jahr=${jahr}`} target="_blank" rel="noreferrer">PDF-Bericht</a>
              <a className="knopf sekundaer" href={`/api/exporte/projekte/csv?jahr=${jahr}`} download>CSV</a>
            </div>
          </section>
          <section className="karte ohne-rand-innen">
            <div className="karte-kopf innen"><h2>Erzeugte Dateien</h2></div>
            {dateienFehler ? <p className="innen-text"><StatusText ton="fehler">Dateiliste konnte nicht geladen werden: {dateienError instanceof Error ? dateienError.message : 'unbekannter Fehler'}</StatusText></p> : dateien.length === 0 ? <p className="leise innen-text">Noch keine Dateien.</p> : (
              <table className="liste">
                <tbody>
                  {dateien.map((d) => (
                    <tr key={d.name}>
                      <td><a href={`/api/exporte/dateien/${encodeURIComponent(d.name)}`} download>{d.name}</a></td>
                      <td className="zahl">{Math.max(1, Math.round(d.groesseBytes / 1024))} KB</td>
                      <td className="leise">{new Date(d.geaendertAm).toLocaleString('de-DE')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
