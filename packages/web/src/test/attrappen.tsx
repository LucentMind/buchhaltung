import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useContext, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { AgentProvider } from '../kontext/AgentKontext';
import { ErfassungKontext } from '../kontext/ErfassungKontext';
import { JahrProvider } from '../kontext/JahrKontext';
import { SperrProvider } from '../kontext/SperrKontext';

/** fetch-Attrappe: der längste passende Pfadanfang (ohne /api) bestimmt die Antwort; unbekannte Pfade liefern 404. */
export function stubApi(antworten: Record<string, unknown>) {
  const f = vi.fn(async (url: string, _init?: RequestInit) => {
    const pfad = url.replace(/^\/api/, '');
    const schluessel = Object.keys(antworten).filter((k) => pfad.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    if (schluessel === undefined) return new Response(JSON.stringify({ fehler: { code: 'NICHT_GEFUNDEN', nachricht: `kein Stub für ${pfad}` } }), { status: 404 });
    return new Response(JSON.stringify(antworten[schluessel]), { status: 200 });
  });
  vi.stubGlobal('fetch', f);
  return f;
}

/** Leerer Erfassungs-Kontext, falls der Test keinen eigenen bereitstellt. */
function ErfassungRahmen({ children }: { children: ReactNode }) {
  const vorhanden = useContext(ErfassungKontext);
  return vorhanden ? <>{children}</> : <ErfassungKontext.Provider value={() => undefined}>{children}</ErfassungKontext.Provider>;
}

/** Provider wie in main.tsx; das Geschäftsjahr steht vorher im localStorage. */
export function huelle(kind: ReactNode, { pfad = '/', jahr = 2026 }: { pfad?: string; jahr?: number } = {}) {
  localStorage.setItem('buchhaltung.jahr', String(jahr));
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <JahrProvider>
        <MemoryRouter initialEntries={[pfad]}>
          <SperrProvider><AgentProvider><ErfassungRahmen>{kind}</ErfassungRahmen></AgentProvider></SperrProvider>
        </MemoryRouter>
      </JahrProvider>
    </QueryClientProvider>
  );
}
