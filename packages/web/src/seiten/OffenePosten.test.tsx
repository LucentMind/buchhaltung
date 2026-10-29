// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { OffenePosten } from './OffenePosten';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const POSTEN = [
  { rechnungId: 1, kundeId: 1, kundeName: 'Kundenfirma GmbH', nummer: 'R-00012', rechnungsdatum: '2026-11-02', faelligAm: '2026-11-16', bruttoCent: 154_700, offenCent: 154_700, ueberfaelligTage: 15, mahnstufe: 0, art: 'rechnung' },
  { rechnungId: null, kundeId: 1, kundeName: 'Kundenfirma GmbH', nummer: null, rechnungsdatum: null, faelligAm: null, bruttoCent: 0, offenCent: -1_000, ueberfaelligTage: 0, mahnstufe: 0, art: 'guthaben' },
];

describe('Seite Offene Posten', () => {
  it('zeigt Posten, Guthaben und Summe', async () => {
    stubApi({ '/offene-posten': POSTEN });
    render(huelle(<OffenePosten />, { pfad: '/offene-posten' }));
    expect(await screen.findByText('R-00012')).toBeTruthy();
    expect(screen.getByText('Guthaben')).toBeTruthy();
    expect(screen.getByText('15')).toBeTruthy();
    expect(screen.getByText('16.11.2026')).toBeTruthy();
    expect(screen.getByText('Summe: 1.537,00 €')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'CSV' }).getAttribute('href')).toContain('/api/offene-posten.csv');
  });

  it('übernimmt den Filter „überfällig“ aus dem Link und gibt ihn an die CSV weiter', async () => {
    const f = stubApi({ '/offene-posten': POSTEN });
    render(huelle(<OffenePosten />, { pfad: '/offene-posten?ueberfaellig=1' }));
    await screen.findByText('R-00012');
    expect((screen.getByLabelText('nur überfällige') as HTMLInputElement).checked).toBe(true);
    expect(f.mock.calls.some(([url]) => String(url).includes('/api/offene-posten?ueberfaellig=1'))).toBe(true);
    expect(screen.getByRole('link', { name: 'CSV' }).getAttribute('href')).toContain('ueberfaellig=1');
  });

  it('mahnt nur überfällige Rechnungen und legt die Mahnung mit Vorschlag an', async () => {
    const oeffnen = vi.fn();
    vi.stubGlobal('open', oeffnen);
    const f = stubApi({
      '/offene-posten': POSTEN,
      '/rechnungen/1/mahnungen/vorschlag': { stufe: 1, datum: '2026-12-01', frist: '2026-12-11', text: 'Bitte überweisen Sie den offenen Betrag.', offenCent: 154_700, warnung: null },
      '/rechnungen/1/mahnungen': { id: 7, stufe: 1, datum: '2026-12-01', frist: '2026-12-11', offenCent: 154_700, text: 'Bitte überweisen Sie den offenen Betrag.' },
    });
    render(huelle(<OffenePosten />, { pfad: '/offene-posten' }));
    expect(await screen.findAllByRole('button', { name: 'Mahnen …' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Mahnen …' }));
    expect(await screen.findByRole('heading', { name: 'Zahlungserinnerung' })).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText('Text') as HTMLTextAreaElement).value).toBe('Bitte überweisen Sie den offenen Betrag.'));
    fireEvent.click(screen.getByRole('button', { name: 'Erstellen' }));
    await waitFor(() => expect(oeffnen).toHaveBeenCalledWith('/api/mahnungen/7/datei', '_blank'));
    const post = f.mock.calls.find(([url, init]) => url === '/api/rechnungen/1/mahnungen' && (init as RequestInit | undefined)?.method === 'POST');
    expect(JSON.parse(String((post![1] as RequestInit).body))).toEqual({ datum: '2026-12-01', frist: '2026-12-11', text: 'Bitte überweisen Sie den offenen Betrag.', frueher: false });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('warnt vor einer vorgezogenen Stufe und markiert sie beim Anlegen', async () => {
    vi.stubGlobal('open', vi.fn());
    const f = stubApi({
      '/offene-posten': POSTEN,
      '/rechnungen/1/mahnungen/vorschlag': { stufe: 2, datum: '2026-12-01', frist: '2026-12-11', text: 'Mahnung', offenCent: 154_700, warnung: 'Die Frist der vorigen Stufe läuft noch bis 05.12.2026' },
      '/rechnungen/1/mahnungen': { id: 8, stufe: 2, datum: '2026-12-01', frist: '2026-12-11', offenCent: 154_700, text: 'Mahnung' },
    });
    render(huelle(<OffenePosten />, { pfad: '/offene-posten' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mahnen …' }));
    expect(await screen.findByText(/Die Frist der vorigen Stufe läuft noch bis 05.12.2026/)).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText('Text') as HTMLTextAreaElement).value).toBe('Mahnung'));
    fireEvent.click(screen.getByRole('button', { name: 'Erstellen' }));
    await waitFor(() => {
      const post = f.mock.calls.find(([url, init]) => url === '/api/rechnungen/1/mahnungen' && (init as RequestInit | undefined)?.method === 'POST');
      expect(JSON.parse(String((post![1] as RequestInit).body)).frueher).toBe(true);
    });
  });
});
