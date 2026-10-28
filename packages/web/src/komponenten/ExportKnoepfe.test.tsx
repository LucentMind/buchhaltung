// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ExportKnoepfe } from './ExportKnoepfe';

afterEach(cleanup);

describe('ExportKnoepfe', () => {
  it('zeigt PDF und CSV erst nach Klick auf den Export-Knopf', () => {
    render(<ExportKnoepfe art="kontenblatt" jahr={2025} konto="1200" />);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Exportieren' }));
    expect(screen.getByRole('menuitem', { name: /PDF/ }).getAttribute('href')).toBe('/api/exporte/auswertung/kontenblatt/pdf?jahr=2025&konto=1200');
    expect(screen.getByRole('menuitem', { name: /CSV/ }).getAttribute('href')).toBe('/api/exporte/auswertung/kontenblatt/csv?jahr=2025&konto=1200');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
