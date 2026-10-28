// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JahrProvider } from '../kontext/JahrKontext';
import { Elster } from './Elster';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Elster', () => {
  it('zeigt gleichlautende Warnungen mehrfach an, ohne doppelte React-Keys', async () => {
    const fehlerausgabe = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ art: 'ust', jahr: 2025, felder: [], warnungen: ['Gleiche Warnung', 'Gleiche Warnung'], hinweis: '' }), { status: 200 })));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><JahrProvider><Elster /></JahrProvider></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findAllByText('Gleiche Warnung')).toHaveLength(2);
    expect(fehlerausgabe.mock.calls.some((a) => String(a[0]).includes('same key'))).toBe(false);
  });

  it('zeigt den Einstieg und je ELSTER-Seite einen Block mit Zeile und Aktion', async () => {
    const feld = (schluessel: string, seite: string, zeile: string | null, aktion: string, geprueft = true) =>
      ({ schluessel, formular: 'Gewerbesteuererklärung', seite, zeile, kennzahl: null, bezeichnung: `Bez ${schluessel}`, format: 'euroCent', aktion, geprueft, wertCent: 100, copy: '1,00', herleitung: '' });
    const h = {
      art: 'gewst', jahr: 2025, tabellenJahr: 2025, einstieg: 'Mein ELSTER › Gewerbesteuererklärung', warnungen: [], hinweis: '',
      felder: [feld('gewst.gewinn', '6 - Gewinn aus Gewerbebetrieb', '39', 'eintragen'), feld('gewst.messbetrag', '', null, 'info'), feld('gewst.verlustvortragAnfang', '21 - Vorjahr', '148', 'eintragen', false)],
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(h), { status: 200 })));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><JahrProvider><Elster /></JahrProvider></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Mein ELSTER › Gewerbesteuererklärung')).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 3 }).map((e) => e.textContent)).toEqual([
      'Gewerbesteuererklärung › 6 - Gewinn aus Gewerbebetrieb', 'Gewerbesteuererklärung › 21 - Vorjahr', 'Nicht in ELSTER (setzt das Finanzamt fest)',
    ]);
    expect(screen.getAllByText('eintragen')).toHaveLength(2);
    expect(screen.getByText('nicht in ELSTER')).toBeTruthy();
    expect(screen.getAllByText('ungeprüft')).toHaveLength(1);
  });
});
