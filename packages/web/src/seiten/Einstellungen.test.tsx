// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { Einstellungen } from './Einstellungen';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Einstellungen', () => {
  it('wechselt über die Unternavigation und zeigt den Import als Gefahrenbereich', async () => {
    stubApi({ '/stammdaten': null, '/einstellungen': null, '/geschaeftsjahre': [], '/konten': [], '/vorlagen': [], '/migration/anpassungsvorschlag': null });
    render(huelle(<Einstellungen />, { pfad: '/einstellungen?bereich=import' }));
    expect(screen.getByRole('link', { name: 'Import und Migration' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('heading', { name: 'Excel-Archiv importieren' })).toBeTruthy();
    const ersetzen = screen.getByLabelText(/vorhandene Daten ersetzen/) as HTMLInputElement;
    fireEvent.click(ersetzen);
    expect(ersetzen.checked).toBe(true);
    expect(screen.getByRole('button', { name: 'Ersetzen und importieren …' })).toBeTruthy();
    expect(screen.queryByText(/Klärungsliste/)).toBeNull();
  });

  it('zeigt ohne Parameter den Bereich Firma und Steuern', () => {
    stubApi({ '/stammdaten': null, '/einstellungen': null, '/geschaeftsjahre': [], '/konten': [], '/vorlagen': [], '/migration/anpassungsvorschlag': null });
    render(huelle(<Einstellungen />, { pfad: '/einstellungen' }));
    expect(screen.getByRole('link', { name: 'Firma und Steuern' }).getAttribute('aria-current')).toBe('page');
  });
});
