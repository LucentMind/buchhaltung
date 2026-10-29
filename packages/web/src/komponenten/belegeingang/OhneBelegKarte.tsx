import { useQueryClient } from '@tanstack/react-query';
import { useState, type DragEvent } from 'react';
import { belegeingangApi } from '../../api/belegeingang';
import { BUCHUNGS_KEYS, useAbschlussStatus } from '../../api/hooks';
import { useJahr } from '../../kontext/JahrKontext';
import { StatusText } from '../ui/Chip';

/** Buchungen des Jahres mit Prüfung BELEG_FEHLT; jede Zeile nimmt eine Datei an und hängt sie über den Eingang direkt an. */
export function OhneBelegKarte() {
  const { jahr } = useJahr();
  const { data } = useAbschlussStatus(jahr);
  const queryClient = useQueryClient();
  const [meldung, setMeldung] = useState<{ id: number; text: string; ton: 'ok' | 'fehler' } | null>(null);
  const ohne = (data?.pruefungen ?? []).filter((p) => p.code === 'BELEG_FEHLT' && p.buchungId !== undefined);

  const anhaengen = async (buchungId: number, datei: File | undefined) => {
    if (!datei) return;
    try {
      const r = await belegeingangApi.aufBuchung(datei, buchungId);
      setMeldung({ id: buchungId, text: r.hingSchon ? 'hing schon an der Buchung' : `${datei.name} angehängt`, ton: 'ok' });
    } catch (err) {
      setMeldung({ id: buchungId, text: err instanceof Error ? err.message : 'Anhängen fehlgeschlagen', ton: 'fehler' });
    }
    await Promise.all(BUCHUNGS_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })));
  };
  const ablegen = (buchungId: number) => (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation(); // nicht zusätzlich in den Eingang der Seite
    void anhaengen(buchungId, e.dataTransfer.files[0]);
  };

  return (
    <section className="karte" aria-labelledby="ohne-beleg">
      <div className="karte-kopf"><h2 id="ohne-beleg">Buchungen ohne Beleg {jahr}</h2></div>
      {!data ? <p className="leise">Lade …</p> : ohne.length === 0 ? <p className="leise">Alle Buchungen über 150 € haben einen Beleg.</p> : (
        <ul className="ohne-beleg">
          {ohne.map((p) => (
            <li key={p.buchungId} onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }} onDrop={ablegen(p.buchungId!)}>
              <span>{p.text}</span>
              <label className="knopf sekundaer">Datei<input className="unsichtbar" type="file" accept=".pdf,.png,.jpg,.jpeg" aria-label={`Beleg für ${p.text}`} onChange={(e) => {
                const datei = e.target.files?.[0];
                e.target.value = '';
                void anhaengen(p.buchungId!, datei);
              }} /></label>
              {meldung && meldung.id === p.buchungId && <StatusText ton={meldung.ton}>{meldung.text}</StatusText>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
