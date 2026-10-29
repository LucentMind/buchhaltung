import { formatEuro } from '@buchhaltung/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { RECHNUNGS_KEYS, rechnungenApi } from '../../api/rechnungen';

const TITEL = { 1: 'Zahlungserinnerung', 2: 'Mahnung', 3: 'Letzte Mahnung' } as const;

export function MahnDialog({ rechnungId, onFertig }: { rechnungId: number; onFertig: () => void }) {
  const { data: v, error } = useQuery({ queryKey: ['mahnvorschlag', rechnungId], queryFn: () => rechnungenApi.mahnVorschlag(rechnungId), gcTime: 0 });
  const [text, setText] = useState('');
  const [frist, setFrist] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const queryClient = useQueryClient();
  useEffect(() => { if (v) { setText(v.text); setFrist(v.frist); } }, [v]);
  const erstellen = async () => {
    if (!v) return;
    setFehler(null);
    setLaeuft(true);
    try {
      const m = await rechnungenApi.mahnen(rechnungId, { datum: v.datum, frist, text, frueher: v.warnung !== null });
      window.open(`/api/mahnungen/${m.id}/datei`, '_blank');
      await Promise.all(RECHNUNGS_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
      onFertig();
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Mahnung fehlgeschlagen');
      setLaeuft(false);
    }
  };
  return (
    <div className="dialog-hintergrund" role="presentation">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="mahnen-titel">
        <h2 id="mahnen-titel">{v ? TITEL[v.stufe] : 'Mahnung erstellen'}</h2>
        {error && <p role="alert">{(error as Error).message}</p>}
        {v && (
          <>
            <p>Offener Betrag: {formatEuro(v.offenCent)}</p>
            {v.warnung && <p role="alert" className="hinweis">{v.warnung}. Mit „Erstellen“ wird die Stufe vorgezogen.</p>}
            <label>Neue Frist<input type="date" value={frist} onChange={(e) => setFrist(e.target.value)} /></label>
            <label>Text<textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} /></label>
            {fehler && <p role="alert">{fehler}</p>}
          </>
        )}
        <div className="aktionen">
          <button type="button" className="sekundaer" autoFocus onClick={onFertig}>Abbrechen</button>
          <button type="button" disabled={!v || laeuft || frist === '' || text.trim() === ''} onClick={() => void erstellen()}>Erstellen</button>
        </div>
      </div>
    </div>
  );
}
