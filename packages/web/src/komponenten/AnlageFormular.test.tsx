// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnlageEingabe, Konto } from '@buchhaltung/shared';
import { AnlageFormular } from './AnlageFormular';

afterEach(cleanup);

const konten: Konto[] = [
  { id: 1, nummer: '0490', name: 'Sonstige BGA', typ: 'aktiv', taxonomiePosition: null, aktiv: true },
  { id: 2, nummer: '4830', name: 'Abschreibungen', typ: 'aufwand', taxonomiePosition: null, aktiv: true },
  { id: 3, nummer: '4840', name: 'Außerplanmäßige AfA', typ: 'aufwand', taxonomiePosition: null, aktiv: true },
];

describe('AnlageFormular', () => {
  it('übergibt eine Anlage in Cent mit Defaults', async () => {
    const onSpeichern = vi.fn(async (_e: AnlageEingabe) => {});
    render(<AnlageFormular konten={konten} jahr={2025} onSpeichern={onSpeichern} />);
    fireEvent.change(screen.getByLabelText('Bezeichnung'), { target: { value: 'Laptop' } });
    fireEvent.change(screen.getByLabelText('Anschaffungsdatum'), { target: { value: '2025-03-10' } });
    fireEvent.change(screen.getByLabelText('Anschaffungskosten netto'), { target: { value: '1.200,00' } });
    fireEvent.change(screen.getByLabelText('Nutzungsdauer (Monate)'), { target: { value: '36' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Anlage speichern' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toEqual({
      bezeichnung: 'Laptop', konto: '0490', afaKonto: '4830', anschaffungDatum: '2025-03-10', anschaffungCent: 120_000, nutzungsdauerMonate: 36,
      methode: 'linear', restwertCent: 0, abgangDatum: null, anschaffungsBuchungId: null, buchwertStartCent: null, buchwertStartJahr: null,
    });
  });

  it('Altanlage: Buchwert und Jahr nur zusammen', async () => {
    const onSpeichern = vi.fn(async (_e: AnlageEingabe) => {});
    render(<AnlageFormular konten={konten} jahr={2025} onSpeichern={onSpeichern} />);
    fireEvent.change(screen.getByLabelText('Bezeichnung'), { target: { value: 'Mobiltelefon' } });
    fireEvent.change(screen.getByLabelText('Anschaffungsdatum'), { target: { value: '2017-12-05' } });
    fireEvent.change(screen.getByLabelText('Anschaffungskosten netto'), { target: { value: '1123,40' } });
    fireEvent.change(screen.getByLabelText('Nutzungsdauer (Monate)'), { target: { value: '36' } });
    fireEvent.change(screen.getByLabelText('Altanlage: Buchwert zum 01.01.'), { target: { value: '0' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Anlage speichern' }).closest('form')!);
    expect(await screen.findByText(/nur zusammen/)).toBeTruthy();
    expect(onSpeichern).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Altanlage: Jahr'), { target: { value: '2025' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Anlage speichern' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toMatchObject({ anschaffungCent: 112_340, buchwertStartCent: 0, buchwertStartJahr: 2025 });
  });
});
