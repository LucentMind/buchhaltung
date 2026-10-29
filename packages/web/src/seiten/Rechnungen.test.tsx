// @vitest-environment jsdom
import type { RechnungKopf } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { Rechnungen } from './Rechnungen';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const kopf = (x: Partial<RechnungKopf>): RechnungKopf => ({
  id: 1, art: 'rechnung', bezugId: null, nummer: 'R-00012', status: 'festgeschrieben', zahlstatus: 'offen', kundeId: 1, kundeName: 'Kundenfirma GmbH', betreff: 'Projekt',
  rechnungsdatum: '2026-11-02', leistungVon: '2026-10-01', leistungBis: '2026-10-31', faelligAm: '2026-11-16', preisart: 'netto', format: 'zugferd',
  nettoCent: 130_000, steuerCent: 24_700, bruttoCent: 154_700, offenCent: 154_700, ueberfaelligTage: 0, mahnstufe: 0, versteuerung: 'ist', buchungId: 5, altpostenGebucht: null, ...x,
});

describe('Seite Rechnungen', () => {
  it('listet Rechnungen und Entwürfe mit Status', async () => {
    stubApi({ '/rechnungen': [kopf({}), kopf({ id: 2, nummer: null, status: 'entwurf', zahlstatus: 'entwurf', offenCent: 0 })], '/kunden': [], '/artikel': [] });
    render(huelle(<Rechnungen />, { pfad: '/rechnungen' }));
    expect(await screen.findByText('R-00012')).toBeTruthy();
    expect(screen.getByText('Entwurf')).toBeTruthy();
    expect(screen.getAllByText('1.547,00 €').length).toBeGreaterThan(0);
  });

  it('Festschreiben-Dialog zeigt die nächste Nummer und fehlende Angaben', async () => {
    stubApi({
      '/rechnungen/2/berechnen': { positionen: [], steuer: [], nettoCent: 0, steuerCent: 0, bruttoCent: 0, rundungsdifferenzCent: 0, naechsteNummer: 'R-00012', befunde: [{ feld: 'registergericht', text: 'Registergericht fehlt (§ 35a GmbHG)', ziel: 'stammdaten' }] },
      '/rechnungen/2': { ...kopf({ id: 2, nummer: null, status: 'entwurf', zahlstatus: 'entwurf' }), kaeuferreferenz: null, kopftext: '', fusstext: null, zahlungstext: null, positionen: [], steuer: [], zuordnungen: [], mahnungen: [], dateiSha256: null, sichtkopieSha256: null },
      '/rechnungen': [kopf({ id: 2, nummer: null, status: 'entwurf', zahlstatus: 'entwurf' })],
      '/kunden': [{ id: 1, nummer: 'K-00001', name: 'Kundenfirma GmbH', typ: 'unternehmen', format: 'zugferd', aktiv: true }],
      '/artikel': [],
    });
    render(huelle(<Rechnungen />, { pfad: '/rechnungen' }));
    fireEvent.click(await screen.findByText('Entwurf'));
    fireEvent.click(await screen.findByRole('button', { name: 'Festschreiben …' }));
    await waitFor(() => expect(screen.getByText(/R-00012/)).toBeTruthy());
    expect(screen.getByText('Registergericht fehlt (§ 35a GmbHG)')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Jetzt festschreiben' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Entwurf löschen fragt nach und löscht erst nach Bestätigung', async () => {
    const api = stubApi({
      '/rechnungen/2': { ...kopf({ id: 2, nummer: null, status: 'entwurf', zahlstatus: 'entwurf' }), kaeuferreferenz: null, kopftext: '', fusstext: null, zahlungstext: null, positionen: [], steuer: [], zuordnungen: [], mahnungen: [], dateiSha256: null, sichtkopieSha256: null },
      '/rechnungen': [kopf({ id: 2, nummer: null, status: 'entwurf', zahlstatus: 'entwurf' })],
      '/kunden': [{ id: 1, nummer: 'K-00001', name: 'Kundenfirma GmbH', typ: 'unternehmen', format: 'zugferd', aktiv: true }],
      '/artikel': [],
    });
    const geloescht = () => (api.mock.calls as unknown[][]).filter((c) => (c[1] as RequestInit | undefined)?.method === 'DELETE').length;
    render(huelle(<Rechnungen />, { pfad: '/rechnungen' }));
    fireEvent.click(await screen.findByText('Entwurf'));
    fireEvent.click(await screen.findByRole('button', { name: 'Entwurf löschen' }));
    expect(screen.getByText(/wird gelöscht/)).toBeTruthy();
    expect(geloescht()).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Löschen' }));
    await waitFor(() => expect(geloescht()).toBe(1));
  });

  it('erfasst einen Altposten aus der Schublade und bucht erst nach Bestätigung', async () => {
    const api = stubApi({
      '/rechnungen/altposten': { ...kopf({ id: 5, art: 'altposten', nummer: 'R-00007' }), kaeuferreferenz: null, kopftext: '', fusstext: null, zahlungstext: null, positionen: [], steuer: [], zuordnungen: [], mahnungen: [], dateiSha256: null, sichtkopieSha256: null },
      '/rechnungen/5': { ...kopf({ id: 5, art: 'altposten', nummer: 'R-00007' }), kaeuferreferenz: null, kopftext: '', fusstext: null, zahlungstext: null, positionen: [], steuer: [], zuordnungen: [], mahnungen: [], dateiSha256: null, sichtkopieSha256: null },
      '/rechnungen': [],
      '/kunden': [{ id: 1, nummer: 'K-00001', name: 'Kundenfirma GmbH', typ: 'unternehmen', format: 'zugferd', aktiv: true }],
      '/artikel': [],
    });
    const gepostet = () => (api.mock.calls as unknown[][]).filter((c) => c[0] === '/api/rechnungen/altposten' && (c[1] as RequestInit | undefined)?.method === 'POST').length;
    render(huelle(<Rechnungen />, { pfad: '/rechnungen' }));
    const knopf = (await screen.findByRole('button', { name: 'Altposten erfassen' })) as HTMLButtonElement;
    await waitFor(() => expect(knopf.disabled).toBe(false));
    fireEvent.click(knopf);
    const dialog = await screen.findByRole('dialog', { name: 'Altposten erfassen' });
    fireEvent.change(within(dialog).getByLabelText('Rechnungsnummer'), { target: { value: 'R-00007' } });
    fireEvent.change(within(dialog).getByLabelText('Rechnungsdatum'), { target: { value: '2025-12-15' } });
    fireEvent.change(within(dialog).getByLabelText('Leistung von'), { target: { value: '2025-12-01' } });
    fireEvent.change(within(dialog).getByLabelText('Fällig am'), { target: { value: '2025-12-29' } });
    fireEvent.change(within(dialog).getByLabelText('Netto 19 %'), { target: { value: '100' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Altposten speichern' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Buchen' }));
    await waitFor(() => expect(gepostet()).toBe(1));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Altposten erfassen' })).toBeNull());
  });
});
