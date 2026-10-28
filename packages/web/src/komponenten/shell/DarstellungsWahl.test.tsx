// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { aufgeloest, K_DARSTELLUNG } from './darstellung';
import { DarstellungsWahl } from './DarstellungsWahl';

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('Darstellung', () => {
  it('löst „System“ nach der Einstellung des Betriebssystems auf', () => {
    expect(aufgeloest('system', true)).toBe('dark');
    expect(aufgeloest('system', false)).toBe('light');
    expect(aufgeloest('dunkel', false)).toBe('dark');
    expect(aufgeloest('hell', true)).toBe('light');
  });

  it('setzt data-theme und merkt sich die Wahl; „System“ löscht sie wieder', () => {
    render(<DarstellungsWahl />);
    expect(document.documentElement.dataset.theme).toBe('light');
    fireEvent.click(screen.getByRole('button', { name: 'Darstellung: Wie das System' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Dunkel' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(K_DARSTELLUNG)).toBe('dunkel');
    fireEvent.click(screen.getByRole('button', { name: 'Darstellung: Dunkel' }));
    expect(screen.getByRole('menuitemradio', { name: 'Dunkel' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Wie das System' }));
    expect(localStorage.getItem(K_DARSTELLUNG)).toBeNull();
  });
});
