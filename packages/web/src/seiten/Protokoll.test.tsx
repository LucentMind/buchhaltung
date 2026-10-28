// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { Protokoll } from './Protokoll';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Protokoll', () => {
  it('zeigt Aktionen im Klartext und verlinkt die Buchung', async () => {
    stubApi({
      '/protokoll': [
        { id: 2, zeitpunkt: '2026-10-28T09:27:42Z', jahr: 2025, buchungId: null, aktion: 'jahr_abgeschlossen', vorher: null, nachher: null, begruendung: null },
        { id: 1, zeitpunkt: '2026-10-27T20:00:00Z', jahr: 2025, buchungId: 17, aktion: 'geaendert', vorher: { text: 'alt' }, nachher: { text: 'neu' }, begruendung: 'Tippfehler' },
      ],
      '/geschaeftsjahre': [],
    });
    render(huelle(<Protokoll />, { jahr: 2025 }));
    expect(await screen.findByText('Geschäftsjahr abgeschlossen')).toBeTruthy();
    expect(screen.queryByText('jahr_abgeschlossen')).toBeNull();
    expect(screen.getByRole('link', { name: 'Buchung öffnen' }).getAttribute('href')).toBe('/buchen?beleg=17');
    expect(screen.getByText('„Tippfehler“')).toBeTruthy();
  });
});
