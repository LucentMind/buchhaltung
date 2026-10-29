// @vitest-environment jsdom
import type { Buchung, Konto } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { NeueBuchung } from './NeueBuchung';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const konten: Konto[] = [
  { id: 1, nummer: '1200', name: 'Bank', typ: 'aktiv', taxonomiePosition: null, aktiv: true },
  { id: 2, nummer: '4950', name: 'Rechts- und Beratungskosten', typ: 'aufwand', taxonomiePosition: null, aktiv: true },
];
const gebucht = { id: 12, belegnummer: '2025-03-012' } as Buchung;

describe('NeueBuchung mit nachBuchen', () => {
  it('ruft nach dem Buchen den Rückruf auf und schließt', async () => {
    stubApi({ '/konten': konten, '/vorlagen': [], '/buchungen': gebucht });
    const nachBuchen = vi.fn(async () => undefined);
    const onSchliessen = vi.fn();
    render(huelle(<NeueBuchung offen titel="Buchung aus „r.pdf“" vorbelegung={{ datum: '2025-03-03', text: 'Muster', betrag: '119,00', richtung: 'ausgabe', gegenkonto: '4950' }} nachBuchen={nachBuchen} onSchliessen={onSchliessen} />));
    expect(await screen.findByText('Buchung aus „r.pdf“')).toBeTruthy();
    expect(screen.queryByLabelText('Beleg (PDF, PNG, JPG)')).toBeNull();
    await waitFor(() => expect((screen.getByLabelText('Gegenkonto') as HTMLSelectElement).value).toBe('4950'));
    fireEvent.click(screen.getByRole('button', { name: 'Buchen' }));
    await waitFor(() => expect(nachBuchen).toHaveBeenCalledWith(gebucht));
    expect(onSchliessen).toHaveBeenCalled();
  });

  it('meldet einen Fehler beim Zuordnen und bleibt offen', async () => {
    stubApi({ '/konten': konten, '/vorlagen': [], '/buchungen': gebucht });
    const onSchliessen = vi.fn();
    render(huelle(<NeueBuchung offen vorbelegung={{ datum: '2025-03-03', text: 'Muster', betrag: '119,00', richtung: 'ausgabe', gegenkonto: '4950' }} nachBuchen={async () => { throw new Error('Buchung gelöscht'); }} onSchliessen={onSchliessen} />));
    await waitFor(() => expect((screen.getByLabelText('Gegenkonto') as HTMLSelectElement).value).toBe('4950'));
    fireEvent.click(screen.getByRole('button', { name: 'Buchen' }));
    expect(await screen.findByText('2025-03-012 gebucht, aber der Beleg wurde nicht zugeordnet: Buchung gelöscht')).toBeTruthy();
    expect(onSchliessen).not.toHaveBeenCalled();
    // Kein zweites Buchen derselben Angaben: der Beleg lässt sich über das Journal zuordnen.
    expect((screen.getByRole('button', { name: 'Buchen' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
