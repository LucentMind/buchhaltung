// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { huelle, stubApi } from './test/attrappen';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('App: Buchungserfassung', () => {
  it('öffnet die Schublade mit ?neu=1, mit dem Buchungsknopf und mit der Taste N', async () => {
    stubApi({ '/geschaeftsjahre': [], '/konten': [], '/vorlagen': [] });
    render(huelle(<App />, { pfad: '/konten?neu=1' }));
    expect(await screen.findByRole('dialog', { name: 'Neue Buchung' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Buchung' }));
    expect(screen.getByRole('dialog', { name: 'Neue Buchung' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'n' });
    expect(screen.getByRole('dialog', { name: 'Neue Buchung' })).toBeTruthy();
  });

  it('ignoriert N beim Tippen in ein Feld', () => {
    stubApi({ '/geschaeftsjahre': [], '/konten': [], '/vorlagen': [] });
    render(huelle(<App />));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Suche' }), { key: 'n' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('App: Mobilmenü', () => {
  it('meldet den Zustand per aria-expanded, fokussiert die Leiste beim Öffnen und schließt mit Escape', () => {
    stubApi({ '/geschaeftsjahre': [] });
    render(huelle(<App />));
    const knopf = screen.getByRole('button', { name: 'Menü öffnen' });
    expect(knopf.getAttribute('aria-expanded')).toBe('false');
    expect(knopf.getAttribute('aria-controls')).toBe('app-leiste');
    fireEvent.click(knopf);
    expect(knopf.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById('app-leiste')?.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(knopf.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(knopf);
  });
});
