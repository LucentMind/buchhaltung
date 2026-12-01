// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { Projekte } from './Projekte';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ALPHA = { id: 1, name: 'Alpha', kuerzel: 'AL', ton: 1, beschreibung: '', status: 'aktiv', startDatum: '2025-01-01', endeDatum: null };
const zeile = (p: typeof ALPHA, umsatz: number, umlage: number) => ({
  projektId: p.id, name: p.name, kuerzel: p.kuerzel, ton: p.ton, status: p.status, umsatzCent: umsatz, direkteKostenCent: 1_000, deckungsbeitragCent: umsatz - 1_000,
  schluessel: 0.25, umlageAnteil: 0.25, umlageCent: umlage, ergebnisCent: umsatz - 1_000 + umlage, margeProzent: 77.5, vorjahr: null,
});
const VERGLEICH = {
  jahr: 2026, modus: 'jahr', startjahr: 2025, vorlaeufig: true, projekte: [zeile(ALPHA, 10_000, -1_250)], nichtVerteiltCent: 0, ertragsteuerCent: -500, jahresergebnisCent: 7_250,
  hinweise: [{ art: 'umsatz_ohne_projekt', jahr: 2026, cent: 30_000 }, { art: 'vorlaeufig', jahr: 2026 }],
};

describe('Seite Projekte', () => {
  it('zeigt den Vergleich mit Hinweisen und Summenzeilen', async () => {
    stubApi({ '/projekte/auswertung': VERGLEICH, '/projekte': [ALPHA], '/einstellungen/projekte': { umlageStartjahr: 2025 } });
    render(huelle(<Projekte />, { pfad: '/projekte', jahr: 2026 }));
    const tabelle = await screen.findByRole('table', { name: 'Projektvergleich 2026' });
    expect(within(tabelle).getByRole('link', { name: 'Alpha' }).getAttribute('href')).toBe('/projekte?projekt=1');
    expect(within(tabelle).getByText('Ertragsteuer')).toBeTruthy();
    expect(within(tabelle).getByText('Jahresergebnis')).toBeTruthy();
    expect(screen.getByText(/ohne Projekt/).closest('a')?.getAttribute('href')).toBe('/buchen?projekt=umsatz_ohne');
    expect(screen.getByText(/vorläufig/)).toBeTruthy();
  });

  it('zeigt Gemeinkosten als positive Kosten, auch in der Summenzeile', async () => {
    stubApi({ '/projekte/auswertung': VERGLEICH, '/projekte': [ALPHA], '/einstellungen/projekte': { umlageStartjahr: 2025 } });
    render(huelle(<Projekte />, { pfad: '/projekte', jahr: 2026 }));
    const tabelle = await screen.findByRole('table', { name: 'Projektvergleich 2026' });
    expect(within(tabelle).getAllByText('12,50')).toHaveLength(2);
    expect(within(tabelle).queryByText('−12,50')).toBeNull();
  });

  it('meldet einen Fehler der Auswertung', async () => {
    const f = vi.fn(async (url: string) => (url.includes('/projekte/auswertung')
      ? new Response(JSON.stringify({ fehler: { code: 'INTERN', nachricht: 'Auswertung kaputt' } }), { status: 500 })
      : new Response(JSON.stringify(url.includes('/einstellungen') ? { umlageStartjahr: 2025 } : [ALPHA]), { status: 200 })));
    vi.stubGlobal('fetch', f);
    render(huelle(<Projekte />, { pfad: '/projekte', jahr: 2026 }));
    expect(await screen.findByText('Auswertung kaputt')).toBeTruthy();
  });

  it('legt ein Projekt über die Schublade an', async () => {
    const f = stubApi({ '/projekte/auswertung': VERGLEICH, '/projekte': [ALPHA], '/einstellungen/projekte': { umlageStartjahr: 2025 } });
    render(huelle(<Projekte />, { pfad: '/projekte', jahr: 2026 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Projekt anlegen' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Werkstatt' } });
    fireEvent.change(screen.getByLabelText('Kürzel'), { target: { value: 'WS' } });
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '2026-01-01' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Speichern' }).closest('form')!);
    await waitFor(() => expect(f.mock.calls.some(([u, i]) => u === '/api/projekte' && (i as RequestInit | undefined)?.method === 'POST')).toBe(true));
  });
});
