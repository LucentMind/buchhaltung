// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssistentEinstellungen } from './AssistentEinstellungen';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('AssistentEinstellungen', () => {
  it('zeigt Anmeldequelle, Zahlen und speichert Modell und Budget', async () => {
    const aufrufe: { url: string; body?: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      aufrufe.push({ url, body: init?.body as string | undefined });
      if (url === '/api/agent/status') return new Response(JSON.stringify({ anmeldequelle: 'claude_login', sdkVersion: null, standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 1, arbeitsordnerBytes: 3 * 1024 * 1024, unterhaltungen: 4 }));
      if (url === '/api/agent/einstellungen' && init?.method === 'PUT') return new Response(JSON.stringify(JSON.parse(init.body as string)));
      if (url === '/api/agent/einstellungen') return new Response(JSON.stringify({ modell: 'claude-opus-5-5', budgetUsd: 5 }));
      if (url === '/api/agent/aufraeumen') return new Response(JSON.stringify({ geloescht: 2 }));
      return new Response('{}', { status: 404 });
    }));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AssistentEinstellungen /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByText('Claude-Login')).toBeTruthy());
    expect(screen.getByText(/4 Unterhaltungen/)).toBeTruthy();
    expect(screen.getByText(/3,0 MB/)).toBeTruthy();
    // Nur Modellnamen; Preise ändern sich und gehören nicht fest in die Oberfläche.
    const optionen = [...(screen.getByLabelText('Standardmodell') as HTMLSelectElement).options].map((o) => o.textContent);
    expect(optionen).toEqual(['Claude Opus 5.5', 'Claude Sonnet 5.5']);
    fireEvent.change(screen.getByLabelText('Standardmodell'), { target: { value: 'claude-sonnet-5-5' } });
    fireEvent.change(screen.getByLabelText('Budget je Unterhaltung (USD)'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(aufrufe.find((a) => a.url === '/api/agent/einstellungen' && a.body)?.body).toBe(JSON.stringify({ modell: 'claude-sonnet-5-5', budgetUsd: 12 })));
    fireEvent.click(screen.getByRole('button', { name: /Anhänge älter als 90 Tage löschen/ }));
    await waitFor(() => expect(screen.getByText(/2 Anhänge gelöscht/)).toBeTruthy());
  });
});
