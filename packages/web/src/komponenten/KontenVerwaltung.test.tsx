// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Konto, KontoEingabe } from '@buchhaltung/shared';
import { KontenVerwaltung } from './KontenVerwaltung';

afterEach(cleanup);

const konten: Konto[] = [
  { id: 1, nummer: '1200', name: 'Bank', typ: 'aktiv', taxonomiePosition: null, aktiv: true },
  { id: 2, nummer: '4806', name: 'Wartungskosten für Hard- und Software', typ: 'aufwand', taxonomiePosition: null, aktiv: true },
  { id: 3, nummer: '4200', name: 'Raumkosten', typ: 'aufwand', taxonomiePosition: null, aktiv: false },
];
const speichern = () => vi.fn(async (_neu: boolean, _e: KontoEingabe) => {});
const absenden = () => fireEvent.submit(screen.getByLabelText('Kontonummer').closest('form')!);

describe('KontenVerwaltung', () => {
  it('zeigt die Kategorie der Erfolgskonten und setzt sie', async () => {
    const onKategorie = vi.fn(async () => {});
    const kategorien = [{ konto: '4806', name: 'Wartungskosten für Hard- und Software', typ: 'aufwand' as const, standard: 'software' as const, kategorie: 'software' as const, ueberschrieben: false }];
    render(<KontenVerwaltung konten={konten} onSpeichern={speichern()} kategorien={kategorien} onKategorie={onKategorie} />);
    const wahl = screen.getByLabelText('Kategorie 4806') as HTMLSelectElement;
    expect(wahl.value).toBe('software');
    expect(screen.queryByLabelText('Kategorie 1200')).toBeNull();
    fireEvent.change(wahl, { target: { value: 'buero' } });
    expect(onKategorie).toHaveBeenCalledWith('4806', 'buero');
  });

  it('legt ein Konto an und schlägt den Typ aus der Nummer vor', async () => {
    const onSpeichern = speichern();
    render(<KontenVerwaltung konten={konten} onSpeichern={onSpeichern} />);
    fireEvent.click(screen.getByRole('button', { name: 'Neues Konto' }));
    fireEvent.change(screen.getByLabelText('Kontonummer'), { target: { value: '4925' } });
    expect((screen.getByLabelText('Kontotyp') as HTMLSelectElement).value).toBe('aufwand');
    fireEvent.change(screen.getByLabelText('Bezeichnung'), { target: { value: ' Telefax und Internetkosten ' } });
    absenden();
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]).toEqual([true, { nummer: '4925', name: 'Telefax und Internetkosten', typ: 'aufwand', taxonomiePosition: null, aktiv: true }]);
  });

  it('ein selbst gewählter Typ wird nicht mehr überschrieben', () => {
    render(<KontenVerwaltung konten={konten} onSpeichern={speichern()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Neues Konto' }));
    fireEvent.change(screen.getByLabelText('Kontotyp'), { target: { value: 'passiv' } });
    fireEvent.change(screen.getByLabelText('Kontonummer'), { target: { value: '1576' } });
    expect((screen.getByLabelText('Kontotyp') as HTMLSelectElement).value).toBe('passiv');
  });

  it('prüft die Nummer vor dem Absenden', async () => {
    const onSpeichern = speichern();
    render(<KontenVerwaltung konten={konten} onSpeichern={onSpeichern} />);
    fireEvent.click(screen.getByRole('button', { name: 'Neues Konto' }));
    fireEvent.change(screen.getByLabelText('Kontonummer'), { target: { value: '49' } });
    fireEvent.change(screen.getByLabelText('Bezeichnung'), { target: { value: 'Zu kurz' } });
    absenden();
    expect(await screen.findByText('Kontonummer muss vierstellig sein')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Kontonummer'), { target: { value: '4806' } });
    absenden();
    expect(await screen.findByText('Konto 4806 existiert bereits')).toBeTruthy();
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('Bearbeiten benennt um, die Nummer bleibt fest', async () => {
    const onSpeichern = speichern();
    render(<KontenVerwaltung konten={konten} onSpeichern={onSpeichern} />);
    fireEvent.click(screen.getByRole('button', { name: '4806 bearbeiten' }));
    expect((screen.getByLabelText('Kontonummer') as HTMLInputElement).readOnly).toBe(true);
    fireEvent.change(screen.getByLabelText('Bezeichnung'), { target: { value: 'Software-Abos' } });
    absenden();
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]).toEqual([false, { nummer: '4806', name: 'Software-Abos', typ: 'aufwand', taxonomiePosition: null, aktiv: true }]);
  });

  it('aktiviert und deaktiviert; Fehler des Servers werden angezeigt', async () => {
    const onSpeichern = vi.fn(async (_neu: boolean, e: KontoEingabe) => {
      if (e.nummer === '1200') throw new Error('Konto 1200 kann nicht deaktiviert werden: es ist das Finanzkonto des Bank-Import-Profils „Commerzbank“');
    });
    render(<KontenVerwaltung konten={konten} onSpeichern={onSpeichern} />);
    fireEvent.click(screen.getByRole('switch', { name: '4200 aktiv' }));
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledWith(false, expect.objectContaining({ nummer: '4200', aktiv: true })));
    fireEvent.click(screen.getByRole('switch', { name: '1200 aktiv' }));
    expect(await screen.findByText(/Finanzkonto des Bank-Import-Profils/)).toBeTruthy();
  });

  it('Suche filtert nach Nummer und Bezeichnung', () => {
    render(<KontenVerwaltung konten={konten} onSpeichern={speichern()} />);
    fireEvent.change(screen.getByLabelText('Konten suchen'), { target: { value: 'raum' } });
    expect(screen.queryByText('Bank')).toBeNull();
    expect(screen.getByText('Raumkosten')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Konten suchen'), { target: { value: '48' } });
    expect(screen.getByText('Wartungskosten für Hard- und Software')).toBeTruthy();
    expect(screen.queryByText('Raumkosten')).toBeNull();
  });

  it('filtert nach Kontotyp und inaktiven Konten', () => {
    render(<KontenVerwaltung konten={konten} onSpeichern={speichern()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aufwand · 2' }));
    expect(screen.queryByText('Bank')).toBeNull();
    expect(screen.getByText('Raumkosten')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'inaktiv · 1' }));
    expect(screen.queryByText('Wartungskosten für Hard- und Software')).toBeNull();
    expect(screen.getByRole('switch', { name: '4200 aktiv' }).getAttribute('aria-checked')).toBe('false');
  });

  it('fällt auf alle zurück, wenn der gewählte Filter keine Konten mehr hat', () => {
    const { rerender } = render(<KontenVerwaltung konten={konten} onSpeichern={speichern()} />);
    fireEvent.click(screen.getByRole('button', { name: 'inaktiv · 1' }));
    rerender(<KontenVerwaltung konten={konten.map((k) => ({ ...k, aktiv: true }))} onSpeichern={speichern()} />);
    expect(screen.getByText('Bank')).toBeTruthy();
    expect(screen.getByText('Raumkosten')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'alle · 3' }).getAttribute('aria-pressed')).toBe('true');
  });
});
