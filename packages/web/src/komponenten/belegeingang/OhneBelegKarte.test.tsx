// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle } from '../../test/attrappen';
import { OhneBelegKarte } from './OhneBelegKarte';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('OhneBelegKarte', () => {
  it('listet Buchungen ohne Beleg und hängt eine gewählte Datei direkt an', async () => {
    const f = vi.fn(async (url: string) => {
      if (url.startsWith('/api/geschaeftsjahre/2026/abschluss')) return new Response(JSON.stringify({ pruefungen: [{ code: 'BELEG_FEHLT', grad: 'hinweis', bereich: 'laufend', text: 'Buchung 2026-03-004 „Hosting“ über 200,00 € hat keinen Beleg', buchungId: 4 }] }));
      if (url.startsWith('/api/belegeingang?buchungId=4')) return new Response(JSON.stringify({ belege: [], hingSchon: false }), { status: 201 });
      return new Response('{}');
    });
    vi.stubGlobal('fetch', f);
    render(huelle(<OhneBelegKarte />, { jahr: 2026 }));
    const feld = await screen.findByLabelText('Beleg für Buchung 2026-03-004 „Hosting“ über 200,00 € hat keinen Beleg');
    fireEvent.change(feld, { target: { files: [new File(['%PDF-'], 'h.pdf')] } });
    await waitFor(() => expect(f.mock.calls.some(([u]) => u === '/api/belegeingang?buchungId=4')).toBe(true));
    expect(await screen.findByText('h.pdf angehängt')).toBeTruthy();
  });

  it('nimmt eine auf die Zeile gezogene Datei an', async () => {
    const f = vi.fn(async (url: string) => {
      if (url.startsWith('/api/geschaeftsjahre/2026/abschluss')) return new Response(JSON.stringify({ pruefungen: [{ code: 'BELEG_FEHLT', grad: 'hinweis', bereich: 'laufend', text: 'Buchung 2026-03-004 „Hosting“ über 200,00 € hat keinen Beleg', buchungId: 4 }] }));
      if (url.startsWith('/api/belegeingang?buchungId=4')) return new Response(JSON.stringify({ belege: [], hingSchon: false }), { status: 201 });
      return new Response('{}');
    });
    vi.stubGlobal('fetch', f);
    render(huelle(<OhneBelegKarte />, { jahr: 2026 }));
    const zeile = (await screen.findByLabelText('Beleg für Buchung 2026-03-004 „Hosting“ über 200,00 € hat keinen Beleg')).closest('li')!;
    fireEvent.drop(zeile, { dataTransfer: { files: [new File(['%PDF-'], 'h.pdf')] } });
    await waitFor(() => expect(f.mock.calls.some(([u]) => u === '/api/belegeingang?buchungId=4')).toBe(true));
  });

  it('zeigt „Lade …“, solange der Abschlussstatus fehlt, und nicht „alles belegt“', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ fehler: { code: 'NICHT_GEFUNDEN', nachricht: 'x' } }), { status: 404 })));
    render(huelle(<OhneBelegKarte />, { jahr: 2026 }));
    expect(screen.getByText('Lade …')).toBeTruthy();
    expect(screen.queryByText(/Alle Buchungen über 150/)).toBeNull();
  });
});
