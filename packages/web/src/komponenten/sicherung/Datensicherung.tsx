import type { SicherungBefund, WiederherstellungVorschau } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { sicherungApi, useSicherungsArchive, useSicherungStatus } from '../../api/sicherung';
import { StatusText } from '../ui/Chip';
import { Dateizone } from '../ui/Dateizone';
import { ANLASS_TEXT, groesse, jahreKurz, zeitpunktDe } from './sicherungHelfer';
import { WiederherstellenDialog } from './WiederherstellenDialog';

function Befunde({ befunde }: { befunde: SicherungBefund[] }) {
  if (befunde.length === 0) return <p><StatusText ton="ok">Keine Befunde.</StatusText></p>;
  return (
    <ul>
      {befunde.map((b, i) => <li key={`${b.code}-${i}`}><StatusText ton={b.schwere === 'fehler' ? 'fehler' : 'warnung'}>{b.text}</StatusText></li>)}
    </ul>
  );
}

export function Datensicherung() {
  const queryClient = useQueryClient();
  const { data: status } = useSicherungStatus();
  const { data: archivDaten, error: archivFehler } = useSicherungsArchive(Boolean(status?.zielordner));
  const archive = status?.zielordner ? (archivDaten ?? []) : [];
  const [pfad, setPfad] = useState('');
  const [meldung, setMeldung] = useState<{ ton: 'ok' | 'fehler'; text: string } | null>(null);
  const [laeuft, setLaeuft] = useState<string | null>(null);
  const [archivErgebnis, setArchivErgebnis] = useState<Record<string, string>>({});
  const [upload, setUpload] = useState<File | null>(null);
  const [vorschau, setVorschau] = useState<WiederherstellungVorschau | null>(null);
  const zielordner = status?.zielordner;
  useEffect(() => setPfad(zielordner ?? ''), [zielordner]);

  const aktualisieren = () => Promise.all(['sicherung-status', 'sicherung-archive'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  const aktion = async (name: string, f: () => Promise<string | void>) => {
    setMeldung(null);
    setLaeuft(name);
    try {
      const text = await f();
      if (text) setMeldung({ ton: 'ok', text });
      await aktualisieren();
    } catch (e) {
      setMeldung({ ton: 'fehler', text: e instanceof Error ? e.message : 'Aktion fehlgeschlagen' });
    } finally {
      setLaeuft(null);
    }
  };
  const speichern = (e: FormEvent) => {
    e.preventDefault();
    void aktion('ziel', async () => {
      await sicherungApi.zielordnerSetzen(pfad);
      return pfad.trim() ? 'Zielordner gespeichert.' : 'Zielordner entfernt.';
    });
  };
  const archivPruefen = (name: string) => aktion(`pruefe-${name}`, async () => {
    const r = await sicherungApi.archivPruefen(name);
    const fehler = r.befunde.filter((b) => b.schwere === 'fehler').length;
    setArchivErgebnis((alt) => ({ ...alt, [name]: r.sperrgrund ?? (fehler > 0 ? `${fehler} Befunde` : 'in Ordnung') }));
  });
  const vorbereiten = (f: () => Promise<WiederherstellungVorschau>) => aktion('vorbereiten', async () => setVorschau(await f()));
  const letzte = status?.letzteSicherung;
  const aufraeumbar = status?.pruefung?.befunde.some((b) => b.code === 'BELEGDATEI_VERWAIST' || b.code === 'TEMP_RESTE') ?? false;

  return (
    <>
      <section className="karte">
        <div className="karte-kopf"><h2>Zielordner</h2></div>
        <form className="maske einspaltig" onSubmit={speichern}>
          <label>
            Ordner für Sicherungen, z. B. auf einer externen Platte oder in einem von OneDrive synchronisierten Ordner
            <input value={pfad} onChange={(e) => setPfad(e.target.value)} placeholder="E:\Sicherung\Buchhaltung" />
          </label>
          <div className="aktionen"><button type="submit" disabled={laeuft !== null}>Prüfen und speichern</button></div>
        </form>
        {zielordner && status && !status.zielErreichbar && <p><StatusText ton="fehler">Zielordner ist nicht erreichbar.</StatusText></p>}
        <p>{letzte ? <>Letzte Sicherung {zeitpunktDe(letzte.zeitpunkt)} ({ANLASS_TEXT[letzte.anlass]}): <code>{letzte.datei}</code></> : 'Noch keine Sicherung.'}</p>
        {status?.letzterFehler && <p><StatusText ton="fehler">Fehler am {zeitpunktDe(status.letzterFehler.zeitpunkt)}: {status.letzterFehler.nachricht}</StatusText></p>}
        <div className="aktionen">
          <button type="button" disabled={!zielordner || laeuft !== null} onClick={() => void aktion('sichern', async () => `Gesichert als ${(await sicherungApi.sichern()).datei}.`)}>
            {laeuft === 'sichern' ? 'Sichere …' : 'Jetzt sichern'}
          </button>
        </div>
        {meldung && <p><StatusText ton={meldung.ton}>{meldung.text}</StatusText></p>}
      </section>

      <section className="karte">
        <div className="karte-kopf"><h2>Sicherungen im Zielordner</h2></div>
        {archivFehler ? <p><StatusText ton="fehler">{archivFehler instanceof Error ? archivFehler.message : 'Sicherungen konnten nicht gelesen werden.'}</StatusText></p>
          : archive.length === 0 ? <p className="leise">Keine Sicherungen gefunden.</p> : (
          <div className="tabelle-rahmen">
            <table className="liste">
              <thead><tr><th>Datum</th><th>Anlass</th><th>Größe</th><th>Jahre</th><th></th></tr></thead>
              <tbody>
                {archive.map((a) => (
                  <tr key={a.name}>
                    <td>{a.erstellt ? zeitpunktDe(a.erstellt) : a.name}</td>
                    <td>{a.anlass ? ANLASS_TEXT[a.anlass] : <StatusText ton="fehler">unlesbar</StatusText>}</td>
                    <td className="zahl">{groesse(a.bytes)}</td>
                    <td>{jahreKurz(a.jahre)}</td>
                    <td>
                      {archivErgebnis[a.name] && <span className="leise">{archivErgebnis[a.name]} </span>}
                      <button type="button" className="sekundaer" disabled={laeuft !== null} onClick={() => void archivPruefen(a.name)}>Prüfen</button>{' '}
                      <button type="button" className="sekundaer" disabled={!a.lesbar || laeuft !== null} onClick={() => void vorbereiten(() => sicherungApi.vorbereiten(a.name))}>Wiederherstellen …</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Dateizone label="Archiv hochladen" accept=".zip" beschreibung="Sicherung als .zip, z. B. von einem anderen Rechner" datei={upload} onDatei={setUpload} />
        <div className="aktionen">
          <button type="button" className="sekundaer" disabled={!upload || laeuft !== null} onClick={() => upload && void vorbereiten(() => sicherungApi.vorbereitenUpload(upload))}>Hochgeladenes Archiv wiederherstellen …</button>
        </div>
      </section>

      <section className="karte">
        <div className="karte-kopf">
          <h2>Daten prüfen</h2>
          {status?.pruefung && <span className="leise">{status.pruefung.art === 'start' ? 'Schnellprüfung beim Start' : 'Vollprüfung'} {zeitpunktDe(status.pruefung.zeitpunkt)}</span>}
        </div>
        {status?.pruefung && <Befunde befunde={status.pruefung.befunde} />}
        <div className="aktionen">
          <button type="button" disabled={laeuft !== null} onClick={() => void aktion('pruefen', async () => { await sicherungApi.pruefen(); })}>{laeuft === 'pruefen' ? 'Prüfe …' : 'Daten prüfen'}</button>
          {aufraeumbar && <button type="button" className="sekundaer" disabled={laeuft !== null} onClick={() => void aktion('verwaiste', async () => `${(await sicherungApi.verwaisteEntfernen()).entfernt} Dateien entfernt.`)}>Verwaiste Belege entfernen</button>}
        </div>
      </section>

      {status && status.wiederherstellungen.length > 0 && (
        <section className="karte">
          <div className="karte-kopf"><h2>Wiederherstellungen</h2></div>
          <ul>
            {[...status.wiederherstellungen].reverse().map((w) => (
              <li key={w.zeitpunkt}>{zeitpunktDe(w.zeitpunkt)}: Stand vom {zeitpunktDe(w.quelleErstellt)} aus <code>{w.quelle}</code>; der vorherige Stand liegt in <code>{w.sicherheitssicherung}</code></li>
            ))}
          </ul>
        </section>
      )}

      {vorschau && <WiederherstellenDialog vorschau={vorschau} onSchliessen={() => setVorschau(null)} onFertig={() => window.location.reload()} />}
    </>
  );
}
