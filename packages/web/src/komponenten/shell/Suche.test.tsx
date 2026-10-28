// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../../test/attrappen';
import { Suche } from './Suche';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Ort() {
  const ort = useLocation();
  return <p>Ort: {ort.pathname}{ort.search}</p>;
}

const buchungen = [{
  id: 7, jahr: 2026, datum: '2026-07-15', belegnummer: '2026-07-002', text: 'Beispiel Software GmbH', herkunft: 'bankimport', abschlussSchritt: null, stornoFuerId: null, notiz: null,
  zeilen: [{ id: 1, konto: '1200', kontoName: 'Bank', seite: 'soll', betragCent: 238_000, steuerschluessel: null, erzeugtDurchSteuer: false }],
}];

describe('Suche', () => {
  it('Strg+K fokussiert, Pfeil und Enter öffnen den Treffer', async () => {
    stubApi({ '/buchungen': buchungen, '/konten': [], '/geschaeftsjahre': [] });
    render(huelle(<><Suche /><Routes><Route path="*" element={<Ort />} /></Routes></>));
    const feld = screen.getByRole('combobox', { name: 'Suche' });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(document.activeElement).toBe(feld);
    fireEvent.change(feld, { target: { value: 'beisp' } });
    expect(await screen.findByRole('option', { name: /Beispiel Software GmbH/ })).toBeTruthy();
    fireEvent.keyDown(feld, { key: 'Enter' });
    expect(screen.getByText('Ort: /buchen?beleg=7')).toBeTruthy();
    expect((feld as HTMLInputElement).value).toBe('');
  });

  it('meldet, wenn nichts gefunden wurde', async () => {
    stubApi({ '/buchungen': buchungen, '/konten': [], '/geschaeftsjahre': [] });
    render(huelle(<Suche />));
    fireEvent.change(screen.getByRole('combobox', { name: 'Suche' }), { target: { value: 'zzz' } });
    expect(await screen.findByText('Keine Treffer in GJ 2026')).toBeTruthy();
  });
});
