// @vitest-environment jsdom
import type { ProjektEingabe } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjektFormular } from './ProjektFormular';

afterEach(cleanup);

describe('ProjektFormular', () => {
  it('legt ein Projekt an', async () => {
    const onSpeichern = vi.fn(async (_e: ProjektEingabe) => {});
    render(<ProjektFormular start={null} onSpeichern={onSpeichern} onAbbrechen={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Kundenprojekt ' } });
    fireEvent.change(screen.getByLabelText('Kürzel'), { target: { value: 'XB' } });
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '2025-08-01' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Farbe 3' }));
    fireEvent.submit(screen.getByRole('button', { name: 'Speichern' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toEqual({ name: 'Kundenprojekt', kuerzel: 'XB', ton: 3, beschreibung: '', status: 'aktiv', startDatum: '2025-08-01', endeDatum: null });
  });

  it('nennt Fehler am Feld und speichert nicht', () => {
    const onSpeichern = vi.fn(async () => {});
    render(<ProjektFormular start={null} onSpeichern={onSpeichern} onAbbrechen={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Kürzel'), { target: { value: 'ZUWEITX' } });
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '2025-08-01' } });
    fireEvent.change(screen.getByLabelText('Ende'), { target: { value: '2025-01-01' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Speichern' }).closest('form')!);
    expect(screen.getByText('Name fehlt')).toBeTruthy();
    expect(screen.getByText('Höchstens 6 Zeichen')).toBeTruthy();
    expect(screen.getByText('Ende liegt vor dem Start')).toBeTruthy();
    expect(onSpeichern).not.toHaveBeenCalled();
  });
});
