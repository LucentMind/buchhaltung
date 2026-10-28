import { AGENT_HERZSCHLAG_MS, type Ereignis, type NummeriertesEreignis } from '@buchhaltung/shared';
import { useEffect, useRef } from 'react';

const ARTEN: Ereignis['art'][] = ['status', 'init', 'text_delta', 'nachricht', 'werkzeug_start', 'werkzeug_ende', 'freigabe_anfrage', 'freigabe_erledigt', 'rueckfrage', 'runde_ende', 'fehler'];

/** Wartezeit vor dem nächsten Verbindungsversuch nach einem endgültigen Abbruch; wächst bis zur Obergrenze. */
export const WIEDERVERBINDEN_MS = [1000, 2000, 5000, 10000];
/** Ohne Ereignis oder `ping` in dieser Zeit gilt die Verbindung als tot (der Vite-Proxy hält sie nach einem Serverneustart offen). */
export const STILLE_MS = AGENT_HERZSCHLAG_MS * 2.5;

/**
 * Hält eine EventSource zur Unterhaltung offen. Der Browser sendet Last-Event-ID beim Reconnect selbst,
 * weil der Server jedes Ereignis mit `id:` kennzeichnet. Ereignisse mit schon gesehener Nummer werden verworfen.
 * Beim ersten Verbinden spielt der Server den Ringpuffer ab Nummer 0 ab; der Verlauf-Reducer ist dagegen idempotent.
 * Antwortet der Server (bzw. der Vite-Proxy beim Neustart) mit einem Fehler statt mit dem Strom, gibt die
 * EventSource endgültig auf; dann öffnet der Hook eine neue mit `?ab=<letzte Nummer>`. Dasselbe geschieht, wenn
 * länger als STILLE_MS nichts ankommt, obwohl der Server alle AGENT_HERZSCHLAG_MS ein `ping` schickt.
 */
export function useAgentStream(unterhaltungId: number | null, onEreignis: (e: NummeriertesEreignis) => void, onVerbindung?: (offen: boolean) => void): void {
  const handler = useRef(onEreignis);
  handler.current = onEreignis;
  const verbindung = useRef(onVerbindung);
  verbindung.current = onVerbindung;
  useEffect(() => {
    if (unterhaltungId === null || typeof EventSource === 'undefined') return undefined;
    let letzteNr = 0;
    let versuch = 0;
    let es: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let waechter: ReturnType<typeof setTimeout> | undefined;
    let beendet = false;
    const neuAufbauen = (quelle: EventSource) => {
      clearTimeout(waechter);
      quelle.close();
      timer = setTimeout(oeffnen, WIEDERVERBINDEN_MS[Math.min(versuch++, WIEDERVERBINDEN_MS.length - 1)]);
    };
    const lebt = (quelle: EventSource) => {
      clearTimeout(waechter);
      waechter = setTimeout(() => { verbindung.current?.(false); neuAufbauen(quelle); }, STILLE_MS);
    };
    const empfange = (ev: MessageEvent) => {
      if (es) lebt(es);
      const e = JSON.parse(ev.data) as NummeriertesEreignis;
      if (e.nr <= letzteNr) return;
      letzteNr = e.nr;
      handler.current(e);
    };
    const oeffnen = () => {
      const url = `/api/agent/unterhaltungen/${unterhaltungId}/stream${letzteNr > 0 ? `?ab=${letzteNr}` : ''}`;
      const quelle = new EventSource(url);
      es = quelle;
      for (const art of ARTEN) quelle.addEventListener(art, empfange as EventListener);
      quelle.addEventListener('ping', () => lebt(quelle));
      quelle.onopen = () => { versuch = 0; lebt(quelle); verbindung.current?.(true); };
      quelle.onerror = () => {
        verbindung.current?.(false);
        if (quelle.readyState !== EventSource.CLOSED || beendet) return;
        neuAufbauen(quelle);
      };
      lebt(quelle);
    };
    oeffnen();
    return () => {
      beendet = true;
      clearTimeout(timer);
      clearTimeout(waechter);
      es?.close();
    };
  }, [unterhaltungId]);
}
