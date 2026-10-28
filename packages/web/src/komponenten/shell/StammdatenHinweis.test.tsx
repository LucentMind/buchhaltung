// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { StammdatenHinweis } from './StammdatenHinweis';

afterEach(cleanup);

describe('StammdatenHinweis', () => {
  it('verweist auf die Firmendaten in den Einstellungen', () => {
    render(<MemoryRouter><StammdatenHinweis /></MemoryRouter>);
    expect(screen.getByRole('status').textContent).toMatch(/Noch keine Firmendaten/);
    expect(screen.getByRole('link', { name: 'Firma und Steuernummer eintragen' }).getAttribute('href')).toBe('/einstellungen?bereich=firma');
  });
});
