import type { AgentAnhang } from '@buchhaltung/shared';
import { useCallback, useRef, useState } from 'react';
import { Icon } from '../shell/Icon';

const ERLAUBT = new Set(['application/pdf', 'image/png', 'image/jpeg']);
const groesse = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** Nimmt Dateien aus Büroklammer oder Ablage an: prüft den Typ und lädt nacheinander hoch. */
export function useAnhangAnnahme(hochladen: (datei: File) => Promise<void>, laedt: boolean) {
  const [fehler, setFehler] = useState<string | null>(null);
  const annehmen = useCallback(async (dateien: FileList | File[] | null) => {
    if (!dateien || laedt) return;
    // Liste kopieren: `e.target.value = ''` leert die FileList des Eingabefelds sofort nach dem Aufruf.
    for (const d of Array.from(dateien)) {
      if (!ERLAUBT.has(d.type)) { setFehler('Nur PDF, PNG und JPEG sind als Anhang erlaubt.'); continue; }
      setFehler(null);
      try { await hochladen(d); } catch (e) { setFehler(e instanceof Error ? e.message : 'Upload fehlgeschlagen'); }
    }
  }, [hochladen, laedt]);
  return { annehmen, fehler, setFehler };
}

/** Chips der hochgeladenen Dateien; ein Chip heißt: die Datei geht mit der nächsten Nachricht mit. */
export function AnhangChips({ anhaenge, entfernen, laedt, fehler }: { anhaenge: AgentAnhang[]; entfernen: (id: number) => void; laedt: boolean; fehler: string | null }) {
  if (anhaenge.length === 0 && !laedt && !fehler) return null;
  return (
    <div className="agent-anhaenge">
      {anhaenge.map((a) => (
        <span key={a.id} className={`agent-chip ${a.belegSha256 ? 'beleg' : ''}`} title={a.belegSha256 ? 'Als Beleg angehängt' : a.mime}>
          <Icon name="bueroklammer" groesse={14} />
          <span className="agent-chip-name">{a.dateiname}</span> <small>{groesse(a.groesseBytes)}</small>
          <button type="button" className="agent-chip-weg" aria-label={`${a.dateiname} entfernen`} onClick={() => entfernen(a.id)}><Icon name="schliessen" groesse={12} /></button>
        </span>
      ))}
      {laedt && <span className="agent-chip laedt">Lädt hoch …</span>}
      {fehler && <span className="agent-anhang-fehler" role="alert">{fehler}</span>}
    </div>
  );
}

/** Büroklammer mit verstecktem Dateifeld. */
export function AnhangKnopf({ onDateien, laedt }: { onDateien: (dateien: File[]) => void; laedt: boolean }) {
  const feld = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="icon" onClick={() => feld.current?.click()} disabled={laedt} title="Datei anhängen" aria-label="Beleg anhängen"><Icon name="bueroklammer" /></button>
      <input ref={feld} type="file" multiple accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" aria-label="Datei anhängen" hidden onChange={(e) => { onDateien(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
    </>
  );
}
