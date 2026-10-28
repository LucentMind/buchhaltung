import { useEffect, useState } from 'react';
import { StatusText } from './ui/Chip';

export function KopierWert({ wert }: { wert: string }) {
  const [kopiert, setKopiert] = useState(false);
  const [fehler, setFehler] = useState(false);
  useEffect(() => {
    if (!kopiert && !fehler) return;
    const t = setTimeout(() => {
      setKopiert(false);
      setFehler(false);
    }, 2000);
    return () => clearTimeout(t);
  }, [kopiert, fehler]);
  const kopieren = async () => {
    try {
      // Ohne gesicherten Kontext (kein HTTPS/localhost) oder bei verweigerter Berechtigung ist die Zwischenablage nicht verfügbar.
      await navigator.clipboard.writeText(wert);
      setFehler(false);
      setKopiert(true);
    } catch {
      setKopiert(false);
      setFehler(true);
    }
  };
  return (
    <span>
      <button type="button" className="sekundaer kopierwert" title="In die Zwischenablage kopieren" onClick={() => void kopieren()}>{wert} ⧉</button>
      {kopiert && <small> kopiert</small>}
      {fehler && <small><StatusText ton="fehler">Kopieren nicht möglich</StatusText></small>}
    </span>
  );
}
