// @vitest-environment jsdom
import type { BelegEingang, BelegKandidat } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BelegZeile } from './BelegZeile';

afterEach(cleanup);

const kandidat = (buchungId: number, text: string): BelegKandidat => ({ buchungId, belegnummer: `2025-03-${String(buchungId).padStart(3, '0')}`, datum: '2025-03-06', text, betragCent: 11_900, jahr: 2025, jahrGesperrt: false, hatBeleg: false, gruende: ['Betrag gleich'] });
const eintrag = (kandidaten: BelegKandidat[]): BelegEingang => ({
  id: 1, sha256: 'a'.repeat(64), dateiname: 'rechnung.pdf', mime: 'application/pdf', groesseBytes: 1000, quelle: 'ablage', status: 'erkannt', hinweis: null, datum: '2025-03-03', betragCent: 11_900, steuerCent: null,
  aussteller: 'Muster', rechnungsnummer: null, erkanntDurch: 'text', kostenUsd: 0, erstelltAm: '2026-10-29T10:00:00.000Z', stufe: 'mehrdeutig', moeglichDoppeltMit: null, kandidaten,
});
const rendern = (e: BelegEingang, onZuordnen = vi.fn(async () => undefined)) => (
  <BelegZeile eintrag={e} anmeldungFehlt={false} onAendern={vi.fn(async () => undefined)} onZuordnen={onZuordnen} onWaehlen={vi.fn()} onLesen={vi.fn(async () => undefined)} onVerwerfen={vi.fn(async () => undefined)} />
);

/** Wählt wie ein Nutzer die Option mit dieser Belegnummer, unabhängig davon, wie ihr Wert aufgebaut ist. */
const waehleKandidat = (belegnummer: string) => {
  const option = screen.getByRole('option', { name: new RegExp(belegnummer) }) as HTMLOptionElement;
  fireEvent.change(screen.getByLabelText('Kandidat'), { target: { value: option.value } });
};

describe('BelegZeile', () => {
  it('der gewählte Kandidat bleibt dieselbe Buchung, auch wenn die Liste neu sortiert zurückkommt', () => {
    const onZuordnen = vi.fn(async () => undefined);
    const a = kandidat(7, 'Muster A');
    const b = kandidat(9, 'Muster B');
    const { rerender } = render(rendern(eintrag([a, b]), onZuordnen));
    waehleKandidat('2025-03-009');
    rerender(rendern(eintrag([b, a]), onZuordnen));
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnen' }));
    expect(onZuordnen).toHaveBeenCalledWith(9);
  });

  it('Standard ist der erste Kandidat; verschwindet der gewählte, gilt wieder der erste', () => {
    const onZuordnen = vi.fn(async () => undefined);
    const a = kandidat(7, 'Muster A');
    const b = kandidat(9, 'Muster B');
    const { rerender } = render(rendern(eintrag([a, b]), onZuordnen));
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnen' }));
    expect(onZuordnen).toHaveBeenLastCalledWith(7);
    waehleKandidat('2025-03-009');
    rerender(rendern(eintrag([a]), onZuordnen));
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnen' }));
    expect(onZuordnen).toHaveBeenLastCalledWith(7);
  });
});
