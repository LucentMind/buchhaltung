// packages/web/src/komponenten/projekte/ProjektDetailAnsicht.test.tsx
// @vitest-environment jsdom
import type { ProjektDetail } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../../test/attrappen';
import { ProjektDetailAnsicht, wasserfallSchritte } from './ProjektDetailAnsicht';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ALPHA = { id: 1, name: 'Alpha', kuerzel: 'AL', ton: 1, beschreibung: '', status: 'aktiv' as const, startDatum: '2025-01-01', endeDatum: null };
const ZEILE = { projektId: 1, name: 'Alpha', kuerzel: 'AL', ton: 1, status: 'aktiv' as const, umsatzCent: 10_000, direkteKostenCent: 1_000, deckungsbeitragCent: 9_000, schluessel: 0.25, umlageAnteil: 0.25, umlageCent: -1_250, ergebnisCent: 7_750, margeProzent: 77.5, vorjahr: null };
const DETAIL: ProjektDetail = {
  projekt: ALPHA, jahr: 2026, modus: 'jahr', vorlaeufig: false, jahrZeile: ZEILE, kumuliertZeile: ZEILE,
  monate: [{ monat: '2026-01', einnahmenCent: 10_000, ausgabenCent: 1_000, umlageCent: -1_250, ergebnisCent: 7_750, kumuliertCent: 7_750 }],
  kategorien: [
    { kategorie: 'umsatz', name: 'Umsatz', direktCent: 10_000, umlageCent: 0, vorjahrCent: null, anteilUmsatz: 1 },
    { kategorie: 'bank', name: 'Bank und Zahlungsverkehr', direktCent: -1_000, umlageCent: -250, vorjahrCent: null, anteilUmsatz: 0.125 },
    { kategorie: 'beitraege', name: 'Beiträge und Versicherungen', direktCent: 0, umlageCent: -1_000, vorjahrCent: null, anteilUmsatz: 0.1 },
  ],
  anlagen: [{ anlageId: 5, bezeichnung: 'Notebook', anschaffungDatum: '2026-01-10', anschaffungCent: 120_000, afaJahrCent: 40_000, buchwertEndeCent: 80_000, abgangDatum: null }],
  hinweise: [{ art: 'afa_abweichung', jahr: 2026, projektId: 1, gebuchtCent: 0, sollCent: 40_000 }],
};

describe('wasserfallSchritte', () => {
  it('Umsatz, direkte Kategorien, Deckungsbeitrag, Gemeinkosten, Ergebnis', () => {
    expect(wasserfallSchritte(DETAIL)).toEqual([
      { name: 'Umsatz', cent: 10_000, art: 'start' },
      { name: 'Bank und Zahlungsverkehr', cent: -1_000, art: 'delta' },
      { name: 'Deckungsbeitrag', cent: 9_000, art: 'summe' },
      { name: 'Gemeinkosten', cent: -1_250, art: 'delta' },
      { name: 'Ergebnis', cent: 7_750, art: 'summe' },
    ]);
  });
});

describe('ProjektDetailAnsicht', () => {
  it('zeigt Kennzahlen, Kategorien, Anlagen und hängt AfA auf Knopfdruck um', async () => {
    const f = stubApi({ '/projekte/1/auswertung': DETAIL, '/projekte/1/afa-umhaengen': { umgehaengt: 1, ohneTreffer: [] }, '/projekte': [ALPHA], '/buchungen': [], '/konten': [] });
    render(huelle(<ProjektDetailAnsicht projektId={1} jahr={2026} modus="jahr" />, { pfad: '/projekte?projekt=1', jahr: 2026 }));
    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Kategorien Alpha 2026' })).toBeTruthy();
    expect(screen.getByText('Notebook')).toBeTruthy();
    expect(screen.getByText('Warenbestand')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'AfA-Buchungen umhängen' }));
    await waitFor(() => expect(f.mock.calls.some(([u, i]) => u === '/api/projekte/1/afa-umhaengen' && (i as RequestInit | undefined)?.method === 'POST')).toBe(true));
    expect(await screen.findByText('1 AfA-Buchung umgehängt')).toBeTruthy();
  });
});
