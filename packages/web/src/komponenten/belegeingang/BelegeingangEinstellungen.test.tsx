// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle } from '../../test/attrappen';
import { BelegeingangEinstellungen } from './BelegeingangEinstellungen';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BelegeingangEinstellungen', () => {
  it('zeigt Modus, Deckel, Modell und Monatskosten und speichert', async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/belegeingang/einstellungen') return new Response(init?.method === 'PUT' ? init.body as string : JSON.stringify({ modus: 'manuell', deckelUsd: 2, modell: 'claude-sonnet-5-5' }));
      return new Response(JSON.stringify({ modus: 'manuell', deckelUsd: 2, modell: 'claude-sonnet-5-5', kostenMonatUsd: 0.42, anmeldungFehlt: false, eintraege: [] }));
    });
    vi.stubGlobal('fetch', f);
    render(huelle(<BelegeingangEinstellungen />));
    expect(await screen.findByText(/0,42 \$ in diesem Monat/)).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText('Monatsdeckel (USD)') as HTMLInputElement).value).toBe('2'));
    fireEvent.click(screen.getByRole('radio', { name: /automatisch/ }));
    fireEvent.change(screen.getByLabelText('Monatsdeckel (USD)'), { target: { value: '3,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(f.mock.calls.some(([u, i]) => u === '/api/belegeingang/einstellungen' && i?.method === 'PUT')).toBe(true));
    const put = f.mock.calls.find(([, i]) => i?.method === 'PUT')!;
    expect(JSON.parse(put[1]!.body as string)).toEqual({ modus: 'automatisch', deckelUsd: 3.5, modell: 'claude-sonnet-5-5' });
  });

  it.each(['', '   ', 'abc', '-1'])('ungültiger Monatsdeckel „%s“ wird nicht gespeichert', async (eingabe) => {
    const f = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === '/api/belegeingang/einstellungen') return new Response(JSON.stringify({ modus: 'manuell', deckelUsd: 7, modell: 'claude-sonnet-5-5' }));
      return new Response(JSON.stringify({ modus: 'manuell', deckelUsd: 7, modell: 'claude-sonnet-5-5', kostenMonatUsd: 0, anmeldungFehlt: false, eintraege: [] }));
    });
    vi.stubGlobal('fetch', f);
    render(huelle(<BelegeingangEinstellungen />));
    await waitFor(() => expect((screen.getByLabelText('Monatsdeckel (USD)') as HTMLInputElement).value).toBe('7'));
    fireEvent.change(screen.getByLabelText('Monatsdeckel (USD)'), { target: { value: eingabe } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Monatsdeckel als Zahl in USD angeben')).toBeTruthy();
    expect(f.mock.calls.some(([, i]) => i?.method === 'PUT')).toBe(false);
  });
});
