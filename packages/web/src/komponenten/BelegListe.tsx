import type { BelegInfo } from '@buchhaltung/shared';
import { useState } from 'react';
import { StatusText } from './ui/Chip';

interface Props {
  belege: BelegInfo[];
  onAnhaengen: (datei: File) => Promise<void>;
  onEntfernen: (sha256: string) => Promise<void>;
}

const groesse = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);

export function BelegListe({ belege, onAnhaengen, onEntfernen }: Props) {
  const [fehler, setFehler] = useState<string | null>(null);
  const ausfuehren = async (aktion: () => Promise<void>) => {
    setFehler(null);
    try {
      await aktion();
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Aktion fehlgeschlagen');
    }
  };
  return (
    <div>
      {belege.length === 0 ? <p>Kein Beleg.</p> : (
        <ul className="belege">
          {belege.map((b) => (
            <li key={b.sha256}>
              <a href={`/api/belege/${b.sha256}`} target="_blank" rel="noreferrer">{b.dateiname}</a>
              <small>{groesse(b.groesseBytes)}</small>
              <button type="button" className="sekundaer" onClick={() => window.confirm(`Beleg „${b.dateiname}“ von der Buchung entfernen?`) && ausfuehren(() => onEntfernen(b.sha256))}>entfernen</button>
            </li>
          ))}
        </ul>
      )}
      <label>Beleg hinzufügen <input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => {
        // Datei zuerst lesen, dann das Feld leeren (sonst ist die Liste im Browser leer).
        const datei = e.target.files?.[0];
        e.target.value = '';
        if (datei) void ausfuehren(() => onAnhaengen(datei));
      }} /></label>
      {fehler && <p><StatusText ton="fehler">{fehler}</StatusText></p>}
    </div>
  );
}
