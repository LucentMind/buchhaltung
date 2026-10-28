// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnhangChips, AnhangKnopf, useAnhangAnnahme } from './Anhaenge';

afterEach(cleanup);
const anhang = { id: 4, unterhaltungId: 1, dateiname: 'rechnung.pdf', mime: 'application/pdf' as const, groesseBytes: 2048, belegSha256: null, erstelltAm: '' };

describe('Anhaenge', () => {
  it('zeigt Chips mit Größe und entfernt sie; ohne Inhalt bleibt nichts stehen', () => {
    const entfernen = vi.fn();
    const { container, rerender } = render(<AnhangChips anhaenge={[anhang]} entfernen={entfernen} laedt={false} fehler={null} />);
    expect(screen.getByText('rechnung.pdf')).toBeTruthy();
    expect(screen.getByText('2 KB')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'rechnung.pdf entfernen' }));
    expect(entfernen).toHaveBeenCalledWith(4);
    rerender(<AnhangChips anhaenge={[]} entfernen={entfernen} laedt={false} fehler={null} />);
    expect(container.innerHTML).toBe('');
    rerender(<AnhangChips anhaenge={[]} entfernen={entfernen} laedt fehler="Datei zu groß" />);
    expect(screen.getByText(/lädt hoch/i)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Datei zu groß');
  });

  it('Büroklammer reicht gewählte Dateien weiter und ist beim Laden gesperrt', () => {
    const onDateien = vi.fn();
    const { rerender } = render(<AnhangKnopf onDateien={onDateien} laedt={false} />);
    const datei = new File(['%PDF-1.4'], 'neu.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Datei anhängen'), { target: { files: [datei] } });
    expect(onDateien).toHaveBeenCalledWith([datei]);
    rerender(<AnhangKnopf onDateien={onDateien} laedt />);
    expect((screen.getByTitle('Datei anhängen') as HTMLButtonElement).disabled).toBe(true);
  });

  it('nimmt nur PDF, PNG und JPEG an und meldet Upload-Fehler', async () => {
    const hochladen = vi.fn(async (d: File) => { if (d.name === 'gross.pdf') throw new Error('Datei zu groß'); });
    const { result } = renderHook(() => useAnhangAnnahme(hochladen, false));
    await act(() => result.current.annehmen([new File(['x'], 'a.txt', { type: 'text/plain' })]));
    expect(hochladen).not.toHaveBeenCalled();
    expect(result.current.fehler).toMatch(/Nur PDF, PNG und JPEG/);
    await act(() => result.current.annehmen([new File(['x'], 'b.png', { type: 'image/png' })]));
    expect(hochladen).toHaveBeenCalledTimes(1);
    expect(result.current.fehler).toBeNull();
    await act(() => result.current.annehmen([new File(['x'], 'gross.pdf', { type: 'application/pdf' })]));
    await waitFor(() => expect(result.current.fehler).toBe('Datei zu groß'));
  });

  it('ignoriert neue Dateien, solange noch hochgeladen wird', async () => {
    const hochladen = vi.fn(async () => undefined);
    const { result } = renderHook(() => useAnhangAnnahme(hochladen, true));
    await act(() => result.current.annehmen([new File(['x'], 'b.png', { type: 'image/png' })]));
    expect(hochladen).not.toHaveBeenCalled();
  });
});
