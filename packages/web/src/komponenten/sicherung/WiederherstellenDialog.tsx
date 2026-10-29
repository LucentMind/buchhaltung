import { bestaetigungFuer, type WiederherstellungVorschau } from '@buchhaltung/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiFehler } from '../../api/client';
import { sicherungApi } from '../../api/sicherung';
import { StatusText } from '../ui/Chip';
import { ANLASS_TEXT, bestaetigungPasst, jahresVergleich, zeitpunktDe } from './sicherungHelfer';

interface Props {
  vorschau: WiederherstellungVorschau;
  onSchliessen: () => void;
  onFertig: () => void;
}

const zelle = (s: { status: string; buchungen: number } | null) => (s ? `${s.buchungen} (${s.status})` : 'nicht enthalten');

export function WiederherstellenDialog({ vorschau, onSchliessen, onFertig }: Props) {
  const [eingabe, setEingabe] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [verbraucht, setVerbraucht] = useState(false);
  const queryClient = useQueryClient();
  const bereit = !vorschau.sperrgrund && bestaetigungPasst(eingabe, vorschau.erstelltDatum) && !laeuft && !verbraucht;

  const abbrechen = async () => {
    try {
      await sicherungApi.verwerfen(vorschau.id);
    } catch {
      // Vorbereitungen räumt der Server sonst nach einem Tag weg.
    }
    onSchliessen();
  };
  const ausfuehren = async () => {
    setLaeuft(true);
    setFehler(null);
    try {
      await sicherungApi.ausfuehren(vorschau.id, eingabe);
      onFertig();
    } catch (e) {
      // Nach einem fehlgeschlagenen Lauf ist die Vorbereitung verbraucht; ein neuer Versuch liefert 404.
      if (e instanceof ApiFehler && e.status === 404) {
        setVerbraucht(true);
        setFehler('Die Vorbereitung ist nicht mehr gültig. Bitte den Dialog schließen und neu öffnen.');
      } else {
        setFehler(e instanceof Error ? e.message : 'Wiederherstellung fehlgeschlagen');
      }
      setLaeuft(false);
      void queryClient.invalidateQueries({ queryKey: ['sicherung-status'] });
    }
  };

  return (
    <div className="dialog-hintergrund" role="presentation">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="wh-titel">
        <h2 id="wh-titel">Sicherung vom {zeitpunktDe(vorschau.erstellt)} wiederherstellen</h2>
        <p className="leise">{vorschau.quelle} · {ANLASS_TEXT[vorschau.anlass]}</p>
        <div className="tabelle-rahmen">
          <table className="liste">
            <thead><tr><th>Jahr</th><th>Sicherung</th><th>Aktuell</th></tr></thead>
            <tbody>
              {jahresVergleich(vorschau.archiv, vorschau.aktuell).map((z) => (
                <tr key={z.jahr}><td>{z.jahr}</td><td>{zelle(z.archiv)}</td><td>{zelle(z.aktuell)}</td></tr>
              ))}
              <tr><td>Belege</td><td>{vorschau.archiv.belege}</td><td>{vorschau.aktuell.belege}</td></tr>
              <tr><td>Letzte Änderung</td><td>{vorschau.archiv.letzteAenderung ? zeitpunktDe(vorschau.archiv.letzteAenderung) : '–'}</td><td>{vorschau.aktuell.letzteAenderung ? zeitpunktDe(vorschau.aktuell.letzteAenderung) : '–'}</td></tr>
              <tr><td>Firma</td><td>{vorschau.archiv.firma || '–'}</td><td>{vorschau.aktuell.firma || '–'}</td></tr>
            </tbody>
          </table>
        </div>
        {vorschau.warnungen.map((w) => <p key={w}><StatusText ton="warnung">{w}</StatusText></p>)}
        {vorschau.befunde.length > 0 && <ul>{vorschau.befunde.map((b, i) => <li key={`${b.code}-${i}`}>{b.text}</li>)}</ul>}
        {vorschau.sperrgrund ? (
          <p><StatusText ton="fehler">{vorschau.sperrgrund}</StatusText></p>
        ) : (
          <>
            <p>Vor dem Überschreiben legt das Programm eine Sicherheitssicherung des aktuellen Stands an.</p>
            <label>
              Zur Bestätigung das Datum der Sicherung eintippen ({bestaetigungFuer(vorschau.erstelltDatum)})
              <input value={eingabe} onChange={(e) => setEingabe(e.target.value)} inputMode="numeric" />
            </label>
          </>
        )}
        {laeuft && <p role="status">Wiederherstellung läuft …</p>}
        {fehler && <p><StatusText ton="fehler">{fehler}</StatusText></p>}
        <div className="aktionen">
          <button type="button" className="sekundaer" disabled={laeuft} onClick={() => void abbrechen()}>Abbrechen</button>
          <button type="button" className="gefahr" disabled={!bereit} onClick={() => void ausfuehren()}>Wiederherstellen</button>
        </div>
      </div>
    </div>
  );
}
