// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../../test/attrappen';
import { RechnungEinstellungKarte } from './RechnungEinstellungKarte';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const E = { iban: '', bic: '', bank: '', kontaktName: '', email: '', telefon: '', website: '', zahlungszielTage: 14, bagatellCent: 500, mahnfristTage: 10, formatRechnung: 'R-{N:5}', formatKunde: 'K-{N:5}', textZahlung: '', textFussUnternehmen: '', textFussPrivat: '', textMahnung1: '', textMahnung2: '', textMahnung3: '', logo: false, letzteRechnung: 0, letzteKunde: 0 };

const putBody = (f: ReturnType<typeof stubApi>) => {
  const put = f.mock.calls.find(([url, init]) => url === '/api/rechnung-einstellungen' && (init as RequestInit | undefined)?.method === 'PUT');
  return put ? JSON.parse(String((put[1] as RequestInit).body)) : undefined;
};

describe('Rechnungseinstellungen', () => {
  it('speichert die IBAN', async () => {
    const f = stubApi({ '/rechnung-einstellungen': E });
    render(huelle(<RechnungEinstellungKarte />));
    fireEvent.change(await screen.findByLabelText('IBAN'), { target: { value: 'DE89370400440532013000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(f.mock.calls.some(([url, init]) => url === '/api/rechnung-einstellungen' && (init as RequestInit | undefined)?.method === 'PUT' && String((init as RequestInit).body).includes('DE89370400440532013000'))).toBe(true));
  });

  it('übernimmt eine geänderte Zahl und lässt die übrigen Werte unverändert', async () => {
    const f = stubApi({ '/rechnung-einstellungen': E });
    render(huelle(<RechnungEinstellungKarte />));
    fireEvent.change(await screen.findByLabelText('Mahnfrist (Tage)'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(putBody(f)).toBeDefined());
    expect(putBody(f)).toMatchObject({ mahnfristTage: 7, zahlungszielTage: 14, bagatellCent: 500, formatRechnung: 'R-{N:5}' });
  });

  it('setzt den Nummernkreis auf die letzte vergebene Nummer', async () => {
    const f = stubApi({ '/rechnung-einstellungen/letzte-nummer': {}, '/rechnung-einstellungen': E });
    render(huelle(<RechnungEinstellungKarte />));
    fireEvent.change(await screen.findByLabelText('Letzte vergebene Nummer'), { target: { value: '11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(f.mock.calls.some(([url, init]) => url === '/api/rechnung-einstellungen/letzte-nummer' && String((init as RequestInit).body) === JSON.stringify({ kreis: 'rechnung', letzte: 11 }))).toBe(true));
    expect(await screen.findByText('Nummernkreis gesetzt')).toBeTruthy();
  });
});
