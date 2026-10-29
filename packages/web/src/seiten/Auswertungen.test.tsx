// @vitest-environment jsdom
import type { Geschaeftsjahr } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { Auswertungen } from './Auswertungen';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const gj = (jahr: number): Geschaeftsjahr => ({ id: jahr, jahr, status: 'abgeschlossen', abgeschlossenAm: null, ebilanzExportiertAm: null, taxonomieVersion: '6.9' });
const bilanz = (bankCent: number) => ({
  stichtag: '2025-12-31', jahresergebnisCent: -23_918, differenzCent: 0, nichtZugeordnet: [],
  summeAktivaCent: 1_462_318 + bankCent, summePassivaCent: 1_462_318 + bankCent,
  aktiva: [
    { schluessel: 'AV', bezeichnung: 'A. Anlagevermögen', betragCent: 0, konten: [] },
    { schluessel: 'UV', bezeichnung: 'B. Umlaufvermögen', betragCent: 1_462_318 + bankCent, konten: [{ konto: '1000', name: 'Kasse', typ: 'aktiv', saldoCent: 1_462_318 }, { konto: '1200', name: 'Bank', typ: 'aktiv', saldoCent: bankCent }] },
  ],
  passiva: [{ schluessel: 'EK', bezeichnung: 'A. Eigenkapital', betragCent: 1_462_318 + bankCent, konten: [] }],
});
const guv = { jahr: 2025, ertraegeCent: 128_000, aufwendungenCent: 151_918, jahresergebnisCent: -23_918, nichtZugeordnet: [], posten: [{ schluessel: 'UMSATZ', bezeichnung: '1. Umsatzerlöse', betragCent: 128_000, konten: [] }, { schluessel: 'SONST_AUFWAND', bezeichnung: '6. Sonstige Aufwendungen', betragCent: 151_918, konten: [] }] };

function stubs() {
  stubApi({
    '/geschaeftsjahre': [gj(2024), gj(2025)],
    '/auswertungen/bilanz?jahr=2025': bilanz(402_150),
    '/auswertungen/bilanz?jahr=2024': bilanz(407_812),
    '/auswertungen/guv': guv,
  });
}

describe('Auswertungen', () => {
  it('zeigt die Bilanz mit Anteilen, Vorjahr und ausgeblendeten Nullposten', async () => {
    stubs();
    render(huelle(<Auswertungen />, { jahr: 2025, pfad: '/auswertungen' }));
    expect(await screen.findByRole('img', { name: /Aktiva Kasse 14\.623,18, Bank 4\.021,50/ })).toBeTruthy();
    expect(await screen.findByText('4.078,12')).toBeTruthy();
    expect(screen.getByText('ausgeblendet: A. Anlagevermögen (0,00)')).toBeTruthy();
    expect(screen.getByText('Aktiva = Passiva')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Vorjahr'));
    expect(screen.queryByText('4.078,12')).toBeNull();
  });

  it('öffnet über ?reiter=guv den Wasserfall', async () => {
    stubs();
    render(huelle(<Auswertungen />, { jahr: 2025, pfad: '/auswertungen?reiter=guv' }));
    expect(screen.getByRole('tab', { name: 'GuV' }).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByRole('img', { name: /Vom Umsatz zum Ergebnis 2025/ })).toBeTruthy();
    expect(screen.getAllByText('−1.519,18').length).toBeGreaterThan(0);
  });

  it('legt die Gliederungstabellen in einen scrollbaren Rahmen, damit bei schmaler Breite nichts abgeschnitten wird', async () => {
    stubs();
    const { container } = render(huelle(<Auswertungen />, { jahr: 2025, pfad: '/auswertungen' }));
    await screen.findByText('Aktiva = Passiva');
    const tabellen = container.querySelectorAll('table.gliederung');
    expect(tabellen.length).toBe(2);
    tabellen.forEach((t) => expect(t.closest('.tabelle-rahmen')).not.toBeNull());
  });

  it('zeigt einen Ladefehler statt endlos „Lade …“', async () => {
    stubs();
    render(huelle(<Auswertungen />, { jahr: 2025, pfad: '/auswertungen?reiter=ust' }));
    expect(await screen.findByText(/Auswertung konnte nicht geladen werden/)).toBeTruthy();
  });

  it('der Anlagenspiegel meldet einen Ladefehler statt „Keine Anlagen“', async () => {
    stubs();
    render(huelle(<Auswertungen />, { jahr: 2025, pfad: '/auswertungen?reiter=anlagenspiegel' }));
    expect(await screen.findByText(/Auswertung konnte nicht geladen werden/)).toBeTruthy();
    expect(screen.queryByText(/Keine Anlagen/)).toBeNull();
  });
});
