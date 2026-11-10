// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { Seitenleiste } from './Seitenleiste';

afterEach(cleanup);

const zeige = (pfad: string, zaehler = { fehler: 0, fristen: 0, klaerungen: 0, belege: 0, ueberfaellig: 0 }) =>
  render(<MemoryRouter initialEntries={[pfad]}><Seitenleiste firma="Muster GmbH" zaehler={zaehler} /></MemoryRouter>);

describe('Seitenleiste', () => {
  it('zeigt alle sechzehn Ziele in vier benannten Gruppen', () => {
    zeige('/');
    const nav = screen.getByRole('navigation', { name: 'Hauptnavigation' });
    // sechzehn Ziele plus die Firmenmarke, die zur Übersicht führt
    expect(within(nav).getAllByRole('link')).toHaveLength(18);
    expect(within(nav).getByTitle('Zur Übersicht').getAttribute('href')).toBe('/');
    for (const gruppe of ['Laufend', 'Bücher', 'Jahresabschluss', 'System']) expect(within(nav).getByText(gruppe)).toBeTruthy();
    expect(within(nav).getByText('Muster GmbH')).toBeTruthy();
  });

  it('markiert die aktive Seite', () => {
    zeige('/auswertungen');
    expect(screen.getByRole('link', { name: /Auswertungen/ }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: /^Übersicht/ }).getAttribute('aria-current')).toBeNull();
  });

  it('zeigt Zähler nur, wenn etwas ansteht', () => {
    zeige('/', { fehler: 3, fristen: 2, klaerungen: 0, belege: 0, ueberfaellig: 0 });
    expect(screen.getByRole('link', { name: /Abschluss.*3 Fehler/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Fristen & Exporte.*2 überfällig/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Bank-Import/ }).textContent).toBe('Bank-Import');
    // Der Fehler-Zähler ist nicht nur rot: Symbol und Titel tragen die Bedeutung mit.
    const fehlerZaehler = screen.getByTitle('3 Fehler');
    expect(fehlerZaehler.querySelector('svg')).not.toBeNull();
  });

  it('zeigt den Belegeingang mit Zähler', () => {
    zeige('/', { fehler: 0, fristen: 0, klaerungen: 0, belege: 3, ueberfaellig: 0 });
    const link = screen.getByRole('link', { name: /Belegeingang/ });
    expect(link.getAttribute('href')).toBe('/belegeingang');
    expect(link.textContent).toContain('3');
  });

  it('zeigt überfällige Rechnungen an den Offenen Posten', () => {
    zeige('/', { fehler: 0, fristen: 0, klaerungen: 0, belege: 0, ueberfaellig: 2 });
    const link = screen.getByRole('link', { name: /Offene Posten/ });
    expect(link.getAttribute('href')).toBe('/offene-posten');
    expect(link.textContent).toContain('2');
    expect(screen.getByTitle('2 überfällige Rechnungen')).toBeTruthy();
  });
});
