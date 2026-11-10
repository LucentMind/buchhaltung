// @vitest-environment jsdom
import type { Kunde, RechnungDetail } from '@buchhaltung/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stubApi } from '../../test/attrappen';
import { RechnungAnsicht } from './RechnungAnsicht';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const rechnung = {
  id: 1, art: 'rechnung', bezugId: null, nummer: 'R-00012', status: 'festgeschrieben', zahlstatus: 'offen', kundeId: 1, kundeName: 'Kundenfirma GmbH', betreff: '',
  rechnungsdatum: '2026-11-02', leistungVon: '2026-10-01', leistungBis: null, faelligAm: '2026-11-16', preisart: 'netto', format: 'zugferd',
  nettoCent: 130_000, steuerCent: 24_700, bruttoCent: 154_700, offenCent: 154_700, ueberfaelligTage: 0, mahnstufe: 0, versteuerung: 'ist', buchungId: 5, altpostenGebucht: null,
  kaeuferreferenz: null, kopftext: '', fusstext: null, zahlungstext: null, positionen: [], steuer: [], zuordnungen: [], mahnungen: [], dateiSha256: null, sichtkopieSha256: null,
} as RechnungDetail;

type Api = ReturnType<typeof stubApi>;
/** Nur schreibende Anfragen; Lesen (Guthaben, Buchungen, offene Rechnungen) zählt nicht. */
const schreibend = (api: Api) => (api.mock.calls as [string, RequestInit | undefined][]).filter(([, i]) => i?.method === 'POST');
const koerper = (api: Api, i = 0) => JSON.parse(schreibend(api)[i]![1]!.body as string);

function zeige(r: RechnungDetail = rechnung, weitere: Record<string, unknown> = {}) {
  const api = stubApi({
    '/rechnungen/1/storno': r, '/rechnungen/1/ausbuchen': {}, '/zuordnungen/9/loesen': {}, '/rechnungen/1/zahlungen': r,
    '/kunden/1/guthaben': { guthabenCent: 0 }, '/kunden/1/guthaben/verrechnen': {}, '/kunden/1/guthaben/erstatten': {}, '/buchungen': [], '/rechnungen?status=offen': [],
    ...weitere,
  });
  const aktion = vi.fn(async (f: () => Promise<unknown>) => { await f(); return true; });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RechnungAnsicht r={r} kunde={undefined as Kunde | undefined} firma="Muster GmbH" heute="2026-11-20" onAktion={aktion} />
    </QueryClientProvider>,
  );
  return api;
}

describe('RechnungAnsicht: Projekt', () => {
  it('weist darauf hin, wenn die Buchung einem anderen Projekt zugeordnet ist', async () => {
    zeige({ ...rechnung, projektId: 3, buchungProjektId: 4 });
    expect(await screen.findByText('Die Buchung dieser Rechnung ist einem anderen Projekt zugeordnet als die Rechnung.')).toBeTruthy();
  });

  it('zeigt keinen Hinweis bei gleichem Projekt', () => {
    zeige({ ...rechnung, projektId: 3, buchungProjektId: 3 });
    expect(screen.queryByText('Die Buchung dieser Rechnung ist einem anderen Projekt zugeordnet als die Rechnung.')).toBeNull();
  });
});

describe('RechnungAnsicht: Rückfragen', () => {
  it('Stornieren fragt nach und sendet erst nach „Bestätigen“', async () => {
    const api = zeige();
    fireEvent.click(screen.getByRole('button', { name: 'Stornieren' }));
    expect(screen.getByRole('dialog').textContent).toContain('R-00012');
    expect(screen.getByRole('dialog').textContent).toContain('1.547,00 €');
    expect(screen.getByRole('dialog').textContent).toContain('lässt sich nicht rückgängig machen');
    expect(schreibend(api)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(schreibend(api)).toHaveLength(1));
    expect(schreibend(api)[0]![0]).toBe('/api/rechnungen/1/storno');
  });

  it('Abbrechen sendet nichts', () => {
    const api = zeige();
    fireEvent.click(screen.getByRole('button', { name: 'Rest ausbuchen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(schreibend(api)).toHaveLength(0);
  });

  it('Forderungsverlust braucht eine Begründung', async () => {
    const api = zeige();
    fireEvent.click(screen.getByRole('button', { name: 'Als Forderungsverlust ausbuchen' }));
    const bestaetigen = screen.getByRole('button', { name: 'Bestätigen' }) as HTMLButtonElement;
    expect(bestaetigen.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'Kunde insolvent' } });
    expect(bestaetigen.disabled).toBe(false);
    fireEvent.click(bestaetigen);
    await waitFor(() => expect(schreibend(api)).toHaveLength(1));
    expect(koerper(api)).toMatchObject({ art: 'verlust', begruendung: 'Kunde insolvent' });
  });

  it('Zuordnung lösen: Rückfrage nennt die Stornierung der Zahlung', async () => {
    const api = zeige({ ...rechnung, offenCent: 0, zahlstatus: 'bezahlt', zuordnungen: [{ id: 9, art: 'zahlung', datum: '2026-11-10', betragCent: 154_700, buchungId: 3, belegnummer: 'B-3', anteile: [] }] } as RechnungDetail);
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnung lösen' }));
    expect(screen.getByRole('dialog').textContent).toContain('Die Zahlung wird storniert');
    expect(schreibend(api)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(schreibend(api)).toHaveLength(1));
  });
});

const zahlungseingang = {
  id: 7, jahr: 2026, datum: '2026-11-10', belegnummer: '2026-11-004', text: 'Kundenfirma Überweisung', herkunft: 'bankimport', abschlussSchritt: null, stornoFuerId: null, notiz: null,
  zeilen: [{ konto: '1200', kontoName: 'Bank', seite: 'soll', betragCent: 100_000, steuerschluessel: null, erzeugtDurchSteuer: false }, { konto: '1400', kontoName: 'Forderungen', seite: 'haben', betragCent: 100_000, steuerschluessel: null, erzeugtDurchSteuer: false }],
};

describe('RechnungAnsicht: Zahlung zuordnen und Guthaben', () => {
  it('Zahlung zuordnen: Buchung mit Haben 1400 wählen, POST erst nach „Bestätigen“', async () => {
    const api = zeige(rechnung, { '/buchungen': [zahlungseingang] });
    fireEvent.click(screen.getByRole('button', { name: 'Zahlung zuordnen' }));
    const auswahl = await screen.findByRole('option', { name: /2026-11-004/ });
    fireEvent.change(screen.getByLabelText('Buchung'), { target: { value: (auswahl as HTMLOptionElement).value } });
    expect((screen.getByLabelText('Betrag') as HTMLInputElement).value).toBe('1.000,00');
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnen' }));
    expect(screen.getByRole('dialog').textContent).toContain('2026-11-004');
    expect(screen.getByRole('dialog').textContent).toContain('R-00012');
    expect(schreibend(api)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(schreibend(api)).toHaveLength(1));
    expect(schreibend(api)[0]![0]).toBe('/api/rechnungen/1/zahlungen');
    expect(koerper(api)).toEqual({ art: 'zuordnen', buchungId: 7, betragCent: 100_000 });
  });

  it('ohne Guthaben keine Guthaben-Aktionen', async () => {
    const api = zeige();
    await waitFor(() => expect(api.mock.calls.some(([u]) => u === '/api/kunden/1/guthaben')).toBe(true));
    expect(screen.queryByRole('button', { name: 'Guthaben verrechnen' })).toBeNull();
  });

  it('Guthaben verrechnen: offene Rechnung des Kunden und Betrag, POST erst nach „Bestätigen“', async () => {
    const zweite = { ...rechnung, id: 2, nummer: 'R-00013', offenCent: 11_900 };
    const api = zeige({ ...rechnung, offenCent: -2_000, zahlstatus: 'bezahlt' } as RechnungDetail, { '/kunden/1/guthaben': { guthabenCent: 2_000 }, '/rechnungen?status=offen': [zweite] });
    expect((await screen.findByText(/Guthaben des Kunden/)).textContent).toContain('20,00 €');
    fireEvent.click(screen.getByRole('button', { name: 'Guthaben verrechnen' }));
    await screen.findByRole('option', { name: /R-00013/ });
    fireEvent.change(screen.getByLabelText('Rechnung'), { target: { value: '2' } });
    expect((screen.getByLabelText('Betrag') as HTMLInputElement).value).toBe('20,00');
    fireEvent.click(screen.getByRole('button', { name: 'Verrechnen' }));
    expect(screen.getByRole('dialog').textContent).toContain('R-00013');
    expect(schreibend(api)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(schreibend(api)).toHaveLength(1));
    expect(schreibend(api)[0]![0]).toBe('/api/kunden/1/guthaben/verrechnen');
    expect(koerper(api)).toEqual({ rechnungId: 2, betragCent: 2_000, datum: '2026-11-20' });
  });

  it('Guthaben erstatten: Konto, Datum, Betrag; Abbrechen sendet nichts', async () => {
    const api = zeige({ ...rechnung, offenCent: 0, zahlstatus: 'bezahlt' } as RechnungDetail, { '/kunden/1/guthaben': { guthabenCent: 2_000 } });
    fireEvent.click(await screen.findByRole('button', { name: 'Guthaben erstatten' }));
    fireEvent.change(screen.getByLabelText('Betrag'), { target: { value: '15,00' } });
    fireEvent.change(screen.getByLabelText('Konto'), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Erstatten' }));
    expect(screen.getByRole('dialog').textContent).toContain('15,00 €');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Abbrechen' }));
    expect(schreibend(api)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Erstatten' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(schreibend(api)).toHaveLength(1));
    expect(schreibend(api)[0]![0]).toBe('/api/kunden/1/guthaben/erstatten');
    expect(koerper(api)).toEqual({ finanzkonto: '1000', datum: '2026-11-20', betragCent: 1_500 });
  });
});
