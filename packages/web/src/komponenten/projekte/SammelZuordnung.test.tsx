// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SammelZuordnung } from './SammelZuordnung';

afterEach(cleanup);
const projekte = [{ id: 3, name: 'Alpha', kuerzel: 'AL', ton: 1, beschreibung: '', status: 'aktiv' as const, startDatum: '2025-01-01', endeDatum: null }];

describe('SammelZuordnung', () => {
  it('ordnet die gefilterten Buchungen zu und meldet das Ergebnis', async () => {
    const onZuordnen = vi.fn(async () => ({ zugeordnet: 4, unveraendert: 1, ohneErfolgskonto: 2 }));
    render(<SammelZuordnung anzahl={7} projekte={projekte} onZuordnen={onZuordnen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Projekt zuordnen …' }));
    fireEvent.change(screen.getByLabelText('Projekt für 7 Buchungen'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: '7 Buchungen zuordnen' }));
    expect(await screen.findByText('4 zugeordnet, 1 unverändert, 2 ohne Erfolgskonto übersprungen')).toBeTruthy();
    expect(onZuordnen).toHaveBeenCalledWith(3);
  });
});
