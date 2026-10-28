import { useRef, useState } from 'react';
import { Icon } from '../shell/Icon';

/** Ablagefläche für eine Datei: Ziehen und Ablegen oder Auswahl über den Knopf. */
export function Dateizone({ label, accept, beschreibung, datei, onDatei }: { label: string; accept: string; beschreibung: string; datei: File | null; onDatei: (f: File | null) => void }) {
  const [ziehen, setZiehen] = useState(false);
  const feld = useRef<HTMLInputElement>(null);
  return (
    <div
      className={ziehen ? 'dateizone ziehen' : 'dateizone'}
      onDragOver={(e) => { e.preventDefault(); setZiehen(true); }}
      onDragLeave={() => setZiehen(false)}
      onDrop={(e) => { e.preventDefault(); setZiehen(false); onDatei(e.dataTransfer.files[0] ?? null); }}
    >
      <Icon name="hochladen" groesse={28} />
      <strong>{datei ? datei.name : 'Datei hierher ziehen'}</strong>
      <span className="leise">{beschreibung} · <button type="button" className="text" onClick={() => feld.current?.click()}>{datei ? 'andere Datei wählen' : 'Datei wählen'}</button></span>
      <input ref={feld} type="file" accept={accept} className="unsichtbar" tabIndex={-1} aria-label={label} onChange={(e) => onDatei(e.target.files?.[0] ?? null)} />
    </div>
  );
}
