// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KopierWert } from './KopierWert';

afterEach(cleanup);

describe('KopierWert', () => {
  it('kopiert den Wert in die Zwischenablage', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<KopierWert wert="12345,67" />);
    fireEvent.click(screen.getByRole('button', { name: /12345,67/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('12345,67'));
    expect(await screen.findByText('kopiert')).toBeTruthy();
  });

  it('meldet „Kopieren nicht möglich“, wenn die Zwischenablage ablehnt', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<KopierWert wert="99,00" />);
    fireEvent.click(screen.getByRole('button', { name: /99,00/ }));
    expect(await screen.findByText(/Kopieren nicht möglich/)).toBeTruthy();
    expect(screen.queryByText('kopiert')).toBeNull();
  });

  it('meldet „Kopieren nicht möglich“, wenn es keine Zwischenablage gibt', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    render(<KopierWert wert="1,00" />);
    fireEvent.click(screen.getByRole('button', { name: /1,00/ }));
    expect(await screen.findByText(/Kopieren nicht möglich/)).toBeTruthy();
  });
});
