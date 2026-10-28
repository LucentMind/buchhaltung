// @vitest-environment jsdom
import type { Buchung, Geschaeftsjahr } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAgent } from '../kontext/AgentKontext';
import { huelle, stubApi } from '../test/attrappen';
import { Buchen } from './Buchen';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const gj: Geschaeftsjahr = { id: 1, jahr: 2026, status: 'offen', abgeschlossenAm: null, ebilanzExportiertAm: null, taxonomieVersion: '6.9' };
const b = (id: number, datum: string, text: string, betragCent: number): Buchung => ({
  id, jahr: 2026, datum, belegnummer: `2026-${datum.slice(5, 7)}-00${id}`, text, herkunft: 'bankimport', abschlussSchritt: null, stornoFuerId: null, notiz: null, belege: [],
  zeilen: [
    { id: id * 10, konto: '4970', kontoName: 'Nebenkosten', seite: 'soll', betragCent, steuerschluessel: null, erzeugtDurchSteuer: false },
    { id: id * 10 + 1, konto: '1200', kontoName: 'Bank', seite: 'haben', betragCent, steuerschluessel: null, erzeugtDurchSteuer: false },
  ],
});
const stubs = () => stubApi({ '/buchungen': [b(1, '2026-09-30', 'Kontoführung', 2_180), b(2, '2026-07-15', 'Beispiel Software GmbH', 238_000)], '/konten': [], '/vorlagen': [], '/geschaeftsjahre': [gj] });

describe('Buchen', () => {
  it('bearbeitet eine Buchung in ihrer Aufklappzeile und kehrt mit Abbrechen zu den Details zurück', async () => {
    stubs();
    render(huelle(<Buchen />, { pfad: '/buchen?beleg=2' }));
    await screen.findByRole('button', { name: 'Beispiel Software GmbH' });
    fireEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }));
    const maske = screen.getByRole('form', { name: 'Buchung 2026-07-002 bearbeiten' });
    expect((within(maske).getByLabelText('Text') as HTMLInputElement).value).toBe('Beispiel Software GmbH');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(maske).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.getByRole('button', { name: 'Beispiel Software GmbH' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('klappt die Buchung aus ?beleg= auf', async () => {
    stubs();
    render(huelle(<Buchen />, { pfad: '/buchen?beleg=2' }));
    const knopf = await screen.findByRole('button', { name: 'Beispiel Software GmbH' });
    expect(knopf.getAttribute('aria-expanded')).toBe('true');
  });

  it('filtert nach fehlendem Beleg und nach Text', async () => {
    stubs();
    render(huelle(<Buchen />, { pfad: '/buchen?ohneBeleg=1' }));
    const schalter = await screen.findByRole('button', { name: 'ohne Beleg · 1' });
    expect(schalter.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Kontoführung' })).toBeNull();
    expect(screen.getByText('1 von 2 Buchungen')).toBeTruthy();
    fireEvent.click(schalter);
    expect(screen.getByRole('button', { name: 'Kontoführung' })).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Im Journal filtern' }), { target: { value: 'konto' } });
    expect(screen.queryByRole('button', { name: 'Beispiel Software GmbH' })).toBeNull();
  });
});

function Sonde() {
  const { auswahl } = useAgent();
  return <output data-testid="auswahl">{JSON.stringify(auswahl)}</output>;
}

describe('Buchen: Auswahl für den Assistenten', () => {
  it('meldet die Buchung aus ?beleg= als Auswahl', async () => {
    stubs();
    render(huelle(<><Sonde /><Buchen /></>, { pfad: '/buchen?beleg=2' }));
    await screen.findByRole('button', { name: 'Beispiel Software GmbH' });
    expect(screen.getByTestId('auswahl').textContent).toBe('{"buchungId":2}');
  });
  it('meldet ohne Parameter keine Auswahl', async () => {
    stubs();
    render(huelle(<><Sonde /><Buchen /></>, { pfad: '/buchen' }));
    await screen.findByRole('button', { name: 'Beispiel Software GmbH' });
    expect(screen.getByTestId('auswahl').textContent).toBe('null');
  });
});
