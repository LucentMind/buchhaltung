// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../../test/attrappen';
import { Kopfleiste } from './Kopfleiste';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Ort() {
  const ort = useLocation();
  return <p>Ort: {ort.pathname}{ort.search}</p>;
}

describe('Kopfleiste', () => {
  it('öffnet mit „+ Buchung“ die Erfassung und mit dem Menüknopf die Seitenleiste', async () => {
    stubApi({ '/geschaeftsjahre': [] });
    const onMenue = vi.fn();
    const onBuchung = vi.fn();
    render(huelle(<><Kopfleiste onMenue={onMenue} onBuchung={onBuchung} rechts={<span>Zusatz</span>} /><Routes><Route path="*" element={<Ort />} /></Routes></>));
    fireEvent.click(screen.getByRole('button', { name: 'Buchung' }));
    expect(onBuchung).toHaveBeenCalled();
    expect(screen.getByText('Ort: /')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Menü öffnen' }));
    expect(onMenue).toHaveBeenCalled();
    expect(screen.getByText('Zusatz')).toBeTruthy();
  });

  it('stellt den Zusatz (Assistent) ganz rechts hinter „+ Buchung“', () => {
    stubApi({ '/geschaeftsjahre': [] });
    render(huelle(<Kopfleiste onMenue={vi.fn()} onBuchung={vi.fn()} rechts={<button type="button">Assistent</button>} />));
    const rechts = screen.getByRole('button', { name: 'Buchung' }).parentElement!;
    expect(rechts.lastElementChild?.textContent).toBe('Assistent');
  });

  it('behält den Namen „Buchung“ auch, wenn schmal nur das Symbol sichtbar ist, und setzt den Status als Titel', async () => {
    stubApi({ '/geschaeftsjahre': [{ id: 1, jahr: 2025, status: 'abgeschlossen', abgeschlossenAm: null, ebilanzExportiertAm: null, taxonomieVersion: '6.9' }] });
    render(huelle(<Kopfleiste onMenue={vi.fn()} onBuchung={vi.fn()} />, { jahr: 2025 }));
    const knopf = screen.getByRole('button', { name: 'Buchung' });
    expect(knopf.getAttribute('aria-label')).toBe('Buchung');
    expect(knopf.querySelector('.schmal-versteckt')?.textContent).toBe('Buchung');
    expect((await screen.findByTitle('abgeschlossen')).querySelector('.unsichtbar')?.textContent).toBe('abgeschlossen');
  });
});
