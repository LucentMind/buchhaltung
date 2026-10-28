// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BelegListe } from './BelegListe';

afterEach(cleanup);
const sha = 'a'.repeat(64);

describe('BelegListe', () => {
  it('verlinkt, entfernt und hängt an', async () => {
    const onAnhaengen = vi.fn().mockResolvedValue(undefined);
    const onEntfernen = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BelegListe belege={[{ sha256: sha, dateiname: 'rechnung.pdf', mime: 'application/pdf', groesseBytes: 2048 }]} onAnhaengen={onAnhaengen} onEntfernen={onEntfernen} />);
    expect(screen.getByRole('link', { name: 'rechnung.pdf' }).getAttribute('href')).toBe(`/api/belege/${sha}`);
    fireEvent.click(screen.getByRole('button', { name: 'entfernen' }));
    await waitFor(() => expect(onEntfernen).toHaveBeenCalledWith(sha));
    const datei = new File(['%PDF-'], 'neu.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Beleg hinzufügen'), { target: { files: [datei] } });
    await waitFor(() => expect(onAnhaengen).toHaveBeenCalledWith(datei));
  });
});
