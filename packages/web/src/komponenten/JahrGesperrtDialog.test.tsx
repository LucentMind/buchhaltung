// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JahrGesperrtDialog } from './JahrGesperrtDialog';

afterEach(cleanup);

const details = { jahr: 2023, abgeschlossenAm: '2024-05-01T10:00:00.000Z', ebilanzExportiertAm: '2024-06-01T10:00:00.000Z', folgejahre: [2024, 2025] };

describe('JahrGesperrtDialog', () => {
  it('nennt Jahr, Folgejahre und E-Bilanz-Export', () => {
    render(<JahrGesperrtDialog details={details} onBestaetigen={() => {}} onAbbrechen={() => {}} onKorrekturImOffenenJahr={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Jahr 2023 ist abgeschlossen' })).toBeTruthy();
    expect(screen.getByText(/2024, 2025/)).toBeTruthy();
    expect(screen.getByText(/E-Bilanz/)).toBeTruthy();
  });

  it('aktiviert Entsperren erst mit Begründung und richtiger Jahreszahl', () => {
    const onBestaetigen = vi.fn();
    render(<JahrGesperrtDialog details={details} onBestaetigen={onBestaetigen} onAbbrechen={() => {}} onKorrekturImOffenenJahr={() => {}} />);
    const knopf = screen.getByRole('button', { name: 'Jahr entsperren' }) as HTMLButtonElement;
    expect(knopf.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'Beleg nachgereicht' } });
    expect(knopf.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Jahreszahl/), { target: { value: '2022' } });
    expect(knopf.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Jahreszahl/), { target: { value: '2023' } });
    expect(knopf.disabled).toBe(false);
    fireEvent.click(knopf);
    expect(onBestaetigen).toHaveBeenCalledWith('Beleg nachgereicht');
  });

  it('bietet Abbrechen und Korrektur im offenen Jahr an', () => {
    const onAbbrechen = vi.fn();
    const onKorrektur = vi.fn();
    render(<JahrGesperrtDialog details={details} onBestaetigen={() => {}} onAbbrechen={onAbbrechen} onKorrekturImOffenenJahr={onKorrektur} />);
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stattdessen im offenen Jahr korrigieren' }));
    expect(onAbbrechen).toHaveBeenCalled();
    expect(onKorrektur).toHaveBeenCalled();
  });

  it('verlangt mindestens 5 Zeichen Begründung', () => {
    render(<JahrGesperrtDialog details={details} onBestaetigen={() => {}} onAbbrechen={() => {}} onKorrekturImOffenenJahr={() => {}} />);
    const knopf = screen.getByRole('button', { name: 'Jahr entsperren' }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText(/Jahreszahl/), { target: { value: '2023' } });
    fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'abcd' } });
    expect(knopf.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'abcde' } });
    expect(knopf.disabled).toBe(false);
  });

  it('sperrt alle Knöpfe, solange die Aktion läuft', () => {
    render(<JahrGesperrtDialog details={details} onBestaetigen={() => {}} onAbbrechen={() => {}} onKorrekturImOffenenJahr={() => {}} laeuft />);
    fireEvent.change(screen.getByLabelText(/Jahreszahl/), { target: { value: '2023' } });
    fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'Beleg nachgereicht' } });
    for (const name of ['Abbrechen', 'Stattdessen im offenen Jahr korrigieren', 'Jahr entsperren']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
