// @vitest-environment jsdom
import type { FreigabeAntwort } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RueckfrageKarte } from './RueckfrageKarte';

afterEach(cleanup);
const fragen = [
  { question: 'Welches Konto?', header: 'Konto', options: [{ label: '4964', description: 'Software-Abos' }, { label: '4980', description: 'Betriebsbedarf' }], multiSelect: false },
  { question: 'Welche Jahre?', header: 'Jahre', options: [{ label: '2025', description: '' }, { label: '2026', description: '' }], multiSelect: true },
];

describe('RueckfrageKarte', () => {
  it('sammelt Einzel-, Mehrfachauswahl und Freitext und sendet alle Antworten', () => {
    const antworten: FreigabeAntwort[] = [];
    render(<RueckfrageKarte eintrag={{ typ: 'rueckfrage', anfrageId: 'a1', fragen, ergebnis: null }} onAntwort={(a) => { antworten.push(a); }} />);
    const senden = screen.getByRole('button', { name: 'Antworten' }) as HTMLButtonElement;
    expect(senden.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('4964'));
    fireEvent.click(screen.getByLabelText('2025'));
    fireEvent.click(screen.getByLabelText('2026'));
    expect(senden.disabled).toBe(false);
    fireEvent.click(senden);
    expect(antworten).toEqual([{ entscheidung: 'antworten', antworten: { 'Welches Konto?': '4964', 'Welche Jahre?': '2025, 2026' } }]);
  });
  it('benennt Radiogruppen nach Anfrage und Fragenindex und sperrt den Knopf beim Senden', async () => {
    let fertig!: () => void;
    const onAntwort = vi.fn(() => new Promise<void>((r) => { fertig = r; }));
    const { container } = render(<RueckfrageKarte eintrag={{ typ: 'rueckfrage', anfrageId: 'a7', fragen: [fragen[0]!, { ...fragen[0]!, multiSelect: false }], ergebnis: null }} onAntwort={onAntwort} />);
    const namen = [...container.querySelectorAll('input[type=radio]')].map((i) => i.getAttribute('name'));
    expect(namen).toEqual(['a7-0', 'a7-0', 'a7-1', 'a7-1']);
    fireEvent.click(screen.getAllByLabelText('4964')[0]!);
    fireEvent.click(screen.getAllByLabelText('4964')[1]!);
    const senden = screen.getByRole('button', { name: 'Antworten' }) as HTMLButtonElement;
    fireEvent.click(senden);
    await waitFor(() => expect(senden.disabled).toBe(true));
    fireEvent.click(senden);
    expect(onAntwort).toHaveBeenCalledTimes(1);
    fertig();
    await waitFor(() => expect(senden.disabled).toBe(false));
  });
  it('Freitext „Sonstiges“ ersetzt die Auswahl', () => {
    const antworten: FreigabeAntwort[] = [];
    render(<RueckfrageKarte eintrag={{ typ: 'rueckfrage', anfrageId: 'a1', fragen: [fragen[0]!], ergebnis: null }} onAntwort={(a) => { antworten.push(a); }} />);
    fireEvent.change(screen.getByPlaceholderText('Sonstiges …'), { target: { value: '4910' } });
    fireEvent.click(screen.getByRole('button', { name: 'Antworten' }));
    expect(antworten[0]).toEqual({ entscheidung: 'antworten', antworten: { 'Welches Konto?': '4910' } });
  });
});
