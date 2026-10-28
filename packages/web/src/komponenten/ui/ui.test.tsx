// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Chip, StatusText } from './Chip';
import { Menue } from './Menue';
import { Reiter } from './Reiter';
import { Schublade } from './Schublade';
import { Seitenkopf } from './Seitenkopf';

afterEach(cleanup);

describe('UI-Bausteine', () => {
  it('Seitenkopf zeigt Bereich, Titel und Aktionen', () => {
    render(<Seitenkopf bereich="Bücher" titel="Auswertungen 2025"><a href="/x">PDF</a></Seitenkopf>);
    expect(screen.getByRole('heading', { level: 1, name: 'Auswertungen 2025' })).toBeTruthy();
    expect(screen.getByText('Bücher')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'PDF' })).toBeTruthy();
  });

  it('Reiter melden die Wahl und markieren den aktiven', () => {
    const onWahl = vi.fn();
    render(<Reiter label="Auswertung" reiter={[{ wert: 'bilanz', name: 'Bilanz' }, { wert: 'guv', name: 'GuV', anzahl: 3 }]} aktiv="bilanz" onWahl={onWahl} />);
    expect(screen.getByRole('tab', { name: 'Bilanz' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: /GuV/ }));
    expect(onWahl).toHaveBeenCalledWith('guv');
  });

  it('Chip und StatusText tragen Text, nicht nur Farbe', () => {
    render(<><Chip ton="fehler">3 Fehler</Chip><StatusText ton="ok">Aktiva = Passiva</StatusText></>);
    expect(screen.getByText('3 Fehler').className).toContain('chip-fehler');
    expect(screen.getByText('Aktiva = Passiva').closest('.status-ok')).toBeTruthy();
  });

  it('Menü öffnet, führt aus und schließt', () => {
    const loeschen = vi.fn();
    render(<Menue label="Aktionen für B-1" punkte={[{ name: 'Bearbeiten', onWahl: () => {} }, { name: 'Löschen …', onWahl: loeschen, gefahr: true }]} />);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Aktionen für B-1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Löschen …' }));
    expect(loeschen).toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Menüliste ist fest positioniert und wird nicht von Tabellenrahmen abgeschnitten', () => {
    render(<Menue label="Aktionen" punkte={[{ name: 'Bearbeiten', onWahl: () => {} }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aktionen' }));
    expect(screen.getByRole('menu').style.position).toBe('fixed');
  });

  it('Schublade schließt mit Escape und mit dem Knopf', () => {
    const zu = vi.fn();
    render(<Schublade titel="Neue Buchung" offen onSchliessen={zu}><p>Inhalt</p></Schublade>);
    expect(screen.getByRole('dialog', { name: 'Neue Buchung' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }));
    expect(zu).toHaveBeenCalledTimes(2);
  });

  it('Schublade holt den Fokus hinein, setzt aria-modal und gibt ihn beim Schließen zurück', () => {
    function Probe() {
      const [offen, setOffen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOffen(true)}>Auslöser</button>
          <Schublade titel="Neue Buchung" offen={offen} onSchliessen={() => setOffen(false)}><input aria-label="Betrag" /></Schublade>
        </>
      );
    }
    render(<Probe />);
    const ausloeser = screen.getByRole('button', { name: 'Auslöser' });
    ausloeser.focus();
    fireEvent.click(ausloeser);
    const dialog = screen.getByRole('dialog', { name: 'Neue Buchung' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(ausloeser);
  });

  it('Schublade ohne fokussierbaren Inhalt fokussiert den Dialog selbst', () => {
    render(<Schublade titel="Leer" offen onSchliessen={() => {}}><p>nur Text</p></Schublade>);
    const dialog = screen.getByRole('dialog', { name: 'Leer' });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});
