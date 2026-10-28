// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { KlaerungsListe } from './KlaerungsListe';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('KlaerungsListe', () => {
  it('zeigt offene Klärungen und markiert sie erledigt', async () => {
    const f = stubApi({
      '/klaerung': [{ id: 3, quelle: 'bankimport', quelleReferenz: 'Zeile 12', datum: '2026-08-03', betragCent: -16_648, text: 'Webhost', vorschlagKonto: '4925', vorschlagGegenkonto: '1200', vorschlagSteuerschluessel: 'RC19_DRITT', hinweis: null, status: 'offen' }],
      '/geschaeftsjahre': [],
    });
    render(huelle(<KlaerungsListe />));
    expect(await screen.findByText('Webhost')).toBeTruthy();
    expect(screen.getByText('03.08.2026')).toBeTruthy();
    expect(screen.getByText('−166,48')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Klärung Webhost erledigt' }));
    await waitFor(() => expect((f.mock.calls as unknown as [string, RequestInit?][]).some(([url, init]) => url === '/api/klaerung/3/erledigt' && init?.method === 'PUT')).toBe(true));
  });
});
