// @vitest-environment jsdom
import type { Geschaeftsjahr } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../../test/attrappen';
import { JahrWechsler } from './JahrWechsler';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const gj = (jahr: number, status: Geschaeftsjahr['status'], abgeschlossenAm: string | null = null): Geschaeftsjahr => ({ id: jahr, jahr, status, abgeschlossenAm, ebilanzExportiertAm: null, taxonomieVersion: '6.9' });

describe('JahrWechsler', () => {
  it('blättert per Pfeil und zeigt den Status als Wort', async () => {
    stubApi({ '/geschaeftsjahre': [gj(2025, 'abgeschlossen', '2026-10-28T09:27:42Z'), gj(2026, 'offen')] });
    render(huelle(<JahrWechsler />, { jahr: 2026 }));
    // Vor dem Laden kennt der Wechsler 2025 noch nicht; erst danach ist „Vorjahr“ frei.
    await waitFor(() => expect((screen.getByRole('button', { name: 'Vorjahr' }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByText('offen')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vorjahr' }));
    expect(screen.getByRole('button', { name: /GJ 2025/ })).toBeTruthy();
    expect(screen.getByText('abgeschlossen')).toBeTruthy();
  });

  it('öffnet die Jahresliste und wählt ein Jahr', async () => {
    stubApi({ '/geschaeftsjahre': [gj(2024, 'geaendert_nach_abschluss', '2026-10-27T21:12:48Z'), gj(2025, 'abgeschlossen', '2026-10-28T09:27:42Z'), gj(2026, 'offen')] });
    render(huelle(<JahrWechsler />, { jahr: 2026 }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Vorjahr' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /GJ 2026/ }));
    const liste = screen.getByRole('listbox', { name: 'Geschäftsjahr wählen' });
    expect(liste.textContent).toContain('abgeschlossen 28.10.2026');
    expect(liste.textContent).toContain('geändert nach Abschluss');
    fireEvent.click(screen.getByRole('button', { name: /^2024/ }));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('button', { name: /GJ 2024/ })).toBeTruthy();
  });
});
