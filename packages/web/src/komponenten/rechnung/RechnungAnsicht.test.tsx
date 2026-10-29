// @vitest-environment jsdom
import type { Kunde, RechnungDetail } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function zeige(r: RechnungDetail = rechnung) {
  const api = stubApi({ '/rechnungen/1/storno': r, '/rechnungen/1/ausbuchen': {}, '/zuordnungen/9/loesen': {} });
  const aktion = vi.fn(async (f: () => Promise<unknown>) => { await f(); return true; });
  render(<RechnungAnsicht r={r} kunde={undefined as Kunde | undefined} firma="Muster GmbH" heute="2026-11-20" onAktion={aktion} />);
  return api;
}

describe('RechnungAnsicht: Rückfragen', () => {
  it('Stornieren fragt nach und sendet erst nach „Bestätigen“', async () => {
    const api = zeige();
    fireEvent.click(screen.getByRole('button', { name: 'Stornieren' }));
    expect(screen.getByRole('dialog').textContent).toContain('R-00012');
    expect(screen.getByRole('dialog').textContent).toContain('1.547,00 €');
    expect(screen.getByRole('dialog').textContent).toContain('lässt sich nicht rückgängig machen');
    expect(api).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    expect(api.mock.calls[0]![0]).toBe('/api/rechnungen/1/storno');
  });

  it('Abbrechen sendet nichts', () => {
    const api = zeige();
    fireEvent.click(screen.getByRole('button', { name: 'Rest ausbuchen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api).not.toHaveBeenCalled();
  });

  it('Forderungsverlust braucht eine Begründung', async () => {
    const api = zeige();
    fireEvent.click(screen.getByRole('button', { name: 'Als Forderungsverlust ausbuchen' }));
    const bestaetigen = screen.getByRole('button', { name: 'Bestätigen' }) as HTMLButtonElement;
    expect(bestaetigen.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'Kunde insolvent' } });
    expect(bestaetigen.disabled).toBe(false);
    fireEvent.click(bestaetigen);
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    expect(JSON.parse(((api.mock.calls as unknown[][])[0]![1] as RequestInit).body as string)).toMatchObject({ art: 'verlust', begruendung: 'Kunde insolvent' });
  });

  it('Zuordnung lösen: Rückfrage nennt die Stornierung der Zahlung', async () => {
    const api = zeige({ ...rechnung, offenCent: 0, zahlstatus: 'bezahlt', zuordnungen: [{ id: 9, art: 'zahlung', datum: '2026-11-10', betragCent: 154_700, buchungId: 3, belegnummer: 'B-3', anteile: [] }] } as RechnungDetail);
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnung lösen' }));
    expect(screen.getByRole('dialog').textContent).toContain('Die Zahlung wird storniert');
    expect(api).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
  });
});
