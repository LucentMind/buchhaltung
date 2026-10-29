// @vitest-environment jsdom
import type { AltpostenEingabe, Kunde } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AltpostenFormular } from './AltpostenFormular';

afterEach(cleanup);

const KUNDEN = [{ id: 3, nummer: 'K-00003', name: 'Kundenfirma GmbH', typ: 'unternehmen', format: 'zugferd', aktiv: true }] as unknown as Kunde[];

function ausfuellen() {
  fireEvent.change(screen.getByLabelText('Rechnungsnummer'), { target: { value: 'R-00007' } });
  fireEvent.change(screen.getByLabelText('Rechnungsdatum'), { target: { value: '2025-12-15' } });
  fireEvent.change(screen.getByLabelText('Leistung von'), { target: { value: '2025-12-01' } });
  fireEvent.change(screen.getByLabelText('Fällig am'), { target: { value: '2025-12-29' } });
}

describe('AltpostenFormular', () => {
  it('berechnet die Steuer aus dem Netto, solange sie nicht von Hand geändert wurde', () => {
    render(<AltpostenFormular kunden={KUNDEN} onSpeichern={async () => undefined} onAbbrechen={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Netto 19 %'), { target: { value: '1.000,00' } });
    expect((screen.getByLabelText('Steuer 19 %') as HTMLInputElement).value).toBe('190,00');
    fireEvent.change(screen.getByLabelText('Netto 19 %'), { target: { value: '2.000' } });
    expect((screen.getByLabelText('Steuer 19 %') as HTMLInputElement).value).toBe('380,00');
    fireEvent.change(screen.getByLabelText('Steuer 19 %'), { target: { value: '379,99' } });
    fireEvent.change(screen.getByLabelText('Netto 19 %'), { target: { value: '2.100' } });
    expect((screen.getByLabelText('Steuer 19 %') as HTMLInputElement).value).toBe('379,99');
  });

  it('fragt vor dem Buchen nach und übergibt Beträge in Cent', async () => {
    const onSpeichern = vi.fn(async (_e: AltpostenEingabe) => undefined);
    render(<AltpostenFormular kunden={KUNDEN} onSpeichern={onSpeichern} onAbbrechen={() => undefined} />);
    ausfuellen();
    fireEvent.change(screen.getByLabelText('Netto 19 %'), { target: { value: '1.300' } });
    fireEvent.click(screen.getByRole('button', { name: 'Altposten speichern' }));
    expect(onSpeichern).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Altposten buchen' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Buchen' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toEqual({
      kundeId: 3, nummer: 'R-00007', rechnungsdatum: '2025-12-15', leistungVon: '2025-12-01', leistungBis: null, faelligAm: '2025-12-29', betreff: '', buchen: true,
      saetze: [{ satz: 19, nettoCent: 130_000, steuerCent: 24_700, erloeskonto: '8400', befreiungsgrund: '' }],
    });
  });

  it('speichert ohne Rückfrage, wenn die Forderung schon im Saldovortrag steht', async () => {
    const onSpeichern = vi.fn(async (_e: AltpostenEingabe) => undefined);
    render(<AltpostenFormular kunden={KUNDEN} onSpeichern={onSpeichern} onAbbrechen={() => undefined} />);
    ausfuellen();
    fireEvent.change(screen.getByLabelText('Netto 19 %'), { target: { value: '100' } });
    fireEvent.click(screen.getByLabelText(/Forderung jetzt buchen/));
    fireEvent.click(screen.getByRole('button', { name: 'Altposten speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toMatchObject({ buchen: false });
  });

  it('nimmt einen 7 %-Anteil mit eigenem Erlöskonto auf', async () => {
    const onSpeichern = vi.fn(async (_e: AltpostenEingabe) => undefined);
    render(<AltpostenFormular kunden={KUNDEN} onSpeichern={onSpeichern} onAbbrechen={() => undefined} />);
    ausfuellen();
    fireEvent.change(screen.getByLabelText('Netto 19 %'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: '7 %-Anteil hinzufügen' }));
    fireEvent.change(screen.getByLabelText('Netto 7 %'), { target: { value: '50' } });
    fireEvent.click(screen.getByLabelText(/Forderung jetzt buchen/));
    fireEvent.click(screen.getByRole('button', { name: 'Altposten speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0].saetze).toEqual([
      { satz: 19, nettoCent: 10_000, steuerCent: 1_900, erloeskonto: '8400', befreiungsgrund: '' },
      { satz: 7, nettoCent: 5_000, steuerCent: 350, erloeskonto: '8300', befreiungsgrund: '' },
    ]);
  });

  it('meldet Fehler des Servers im Formular und verlangt mindestens einen Betrag', async () => {
    const onSpeichern = vi.fn(async (_e: AltpostenEingabe) => { throw new Error('Rechnungsnummer ist schon vergeben'); });
    render(<AltpostenFormular kunden={KUNDEN} onSpeichern={onSpeichern} onAbbrechen={() => undefined} />);
    ausfuellen();
    fireEvent.click(screen.getByLabelText(/Forderung jetzt buchen/));
    fireEvent.click(screen.getByRole('button', { name: 'Altposten speichern' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Netto-Betrag fehlt');
    expect(onSpeichern).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Netto 19 %'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Altposten speichern' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Rechnungsnummer ist schon vergeben');
  });
});
