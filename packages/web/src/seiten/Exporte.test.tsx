// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TaxonomieZuordnung } from '../komponenten/TaxonomieZuordnung';
import { JahrProvider } from '../kontext/JahrKontext';
import { Exporte } from './Exporte';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** fetch-Attrappe: Prüfung liefert 404, alles andere eine leere Liste. */
function stubFetch() {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.startsWith('/api/exporte/ebilanz/')) {
      return new Response(JSON.stringify({ fehler: { code: 'NICHT_GEFUNDEN', nachricht: 'Geschäftsjahr 2025 nicht gefunden' } }), { status: 404 });
    }
    return new Response('[]', { status: 200 });
  }));
}

const huelle = (kind: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><JahrProvider>{kind}</JahrProvider></MemoryRouter>
  </QueryClientProvider>
);

describe('Fehleranzeige der E-Bilanz-Prüfung', () => {
  it('Exporte zeigt eine verständliche Meldung statt dauerhaft „Lade …“', async () => {
    stubFetch();
    render(huelle(<Exporte />));
    await waitFor(() => expect(screen.getByText(/gibt es noch kein Geschäftsjahr oder die Prüfung ist fehlgeschlagen: Geschäftsjahr 2025 nicht gefunden/)).toBeTruthy());
    expect(screen.queryByText('Lade …')).toBeNull();
  });

  it('TaxonomieZuordnung zeigt dieselbe Meldung', async () => {
    stubFetch();
    render(huelle(<TaxonomieZuordnung jahr={2025} />));
    await waitFor(() => expect(screen.getByText(/Für 2025 gibt es noch kein Geschäftsjahr oder die Prüfung ist fehlgeschlagen: Geschäftsjahr 2025 nicht gefunden/)).toBeTruthy());
    expect(screen.queryByText('Lade …')).toBeNull();
  });
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const PRUEFUNG_OK = { jahr: 2026, version: '6.9', status: 'V', fehler: [], warnungen: [], konten: [] };
const FRIST = { jahr: 2025, art: 'ust', name: 'Umsatzsteuererklärung', faelligAm: '2026-07-31', erledigtAm: null, notiz: '', ueberfaellig: true, hinweis: null };

describe('Fehlerbehandlung der Seite Exporte', () => {
  it('zeigt Ladefehler von Fristen und Dateiliste als Fehler, nicht als „Keine …“', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.startsWith('/api/exporte/ebilanz/')) return json(200, PRUEFUNG_OK);
      return json(500, { fehler: { code: 'INTERN', nachricht: 'Datenbank gesperrt' } });
    }));
    render(huelle(<Exporte />));
    expect(await screen.findByText(/Fristen konnten nicht geladen werden: Datenbank gesperrt/)).toBeTruthy();
    expect(await screen.findByText(/Dateiliste konnte nicht geladen werden: Datenbank gesperrt/)).toBeTruthy();
    expect(screen.queryByText('Keine Fristen.')).toBeNull();
    expect(screen.queryByText('Noch keine Dateien.')).toBeNull();
  });

  it('zeigt einen Fehler beim Speichern einer Frist in der Meldung', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/exporte/ebilanz/')) return json(200, PRUEFUNG_OK);
      if (url === '/api/fristen' && init?.method === undefined) return json(200, [FRIST]);
      if (url.startsWith('/api/fristen/')) return json(500, { fehler: { code: 'INTERN', nachricht: 'Speichern kaputt' } });
      return json(200, []);
    }));
    render(huelle(<Exporte />));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Umsatzsteuererklärung 2025 erledigt' }));
    expect(await screen.findByText(/Frist konnte nicht gespeichert werden: Speichern kaputt/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole('checkbox', { name: 'Umsatzsteuererklärung 2025 erledigt' }) as HTMLInputElement).disabled).toBe(false));
  });

  it('lädt die Prüfung neu, wenn der Export an Prüffehlern scheitert', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/exporte/ebilanz/') && init?.method === 'POST') {
        return json(422, { fehler: { code: 'EBILANZ_PRUEFUNG', nachricht: 'E-Bilanz 2026: 1 Prüffehler' } });
      }
      if (url.startsWith('/api/exporte/ebilanz/')) return json(200, PRUEFUNG_OK);
      return json(200, []);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(huelle(<Exporte />));
    fireEvent.click(await screen.findByRole('button', { name: 'XBRL-Datei erzeugen' }));
    expect(await screen.findByText(/Die Prüfung hat Fehler gefunden/)).toBeTruthy();
    const pruefungsAbrufe = () => fetchMock.mock.calls.filter(([u, i]) => String(u).startsWith('/api/exporte/ebilanz/') && i?.method === undefined).length;
    await waitFor(() => expect(pruefungsAbrufe()).toBe(2));
  });
});

describe('Kennung der E-Bilanz-Übermittlung', () => {
  const jahr = new Date().getFullYear();
  const gj = (ebilanzExportiertAm: string | null) => ({ id: 1, jahr, status: 'abgeschlossen', abgeschlossenAm: null, ebilanzExportiertAm, taxonomieVersion: '6.9' });
  const stub = (exportiertAm: string | null) => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/exporte/ebilanz/') && init?.method === 'POST') return json(200, { dateien: [`ebilanz-${jahr}.xbrl`], pruefung: PRUEFUNG_OK });
      if (url.startsWith('/api/exporte/ebilanz/')) return json(200, { ...PRUEFUNG_OK, jahr });
      if (url === '/api/geschaeftsjahre') return json(200, [gj(exportiertAm)]);
      return json(200, []);
    });
    vi.stubGlobal('fetch', fetchMock);
    return () => fetchMock.mock.calls.filter(([u, i]) => String(u).startsWith('/api/exporte/ebilanz/') && i?.method === 'POST').map(([, i]) => JSON.parse(String(i?.body)));
  };

  it('sendet standardmäßig „erstmalig“ und zeigt ohne früheren Export keinen Hinweis', async () => {
    const posts = stub(null);
    render(huelle(<Exporte />));
    const auswahl = (await screen.findByRole('combobox', { name: /Kennung der Übermittlung/ })) as HTMLSelectElement;
    expect(auswahl.value).toBe('E');
    expect([...auswahl.options].map((o) => o.value)).toEqual(['E', 'B', 'G', 'BG', 'I', 'sK']);
    expect(screen.queryByText(/wurde bereits am/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'XBRL-Datei erzeugen' }));
    await waitFor(() => expect(posts()).toEqual([{ revisionStatus: 'E' }]));
  });

  it('weist nach einem früheren Export auf die Berichtigung hin und sendet die gewählte Kennung', async () => {
    const posts = stub(`${jahr}-03-01T10:00:00.000Z`);
    render(huelle(<Exporte />));
    expect(await screen.findByText(new RegExp(`Für ${jahr} wurde bereits am 01\.03\.${jahr} eine E-Bilanz erzeugt.*„berichtigt“ wählen`))).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: /Kennung der Übermittlung/ }), { target: { value: 'B' } });
    fireEvent.click(screen.getByRole('button', { name: 'XBRL-Datei erzeugen' }));
    await waitFor(() => expect(posts()).toEqual([{ revisionStatus: 'B' }]));
  });
});
