// @vitest-environment jsdom
import type { Einstellungen, Stammdaten } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StammdatenFormular } from './StammdatenFormular';

afterEach(cleanup);

const stammdaten: Stammdaten = {
  firma: 'Muster GmbH', rechtsform: 'GmbH', strasse: '', hausnummer: '', plz: '', ort: 'München', registergericht: 'Amtsgericht München',
  handelsregisternummer: 'HRB 123456', bundesland: 'BY', steuernummer: '181/815/08155', finanzamt: 'München', ustId: '', wirtschaftsId: '', geschaeftsfuehrer: '',
  gesellschafter: '', steuerlicheBeratung: false, angabenUnterBilanz: 'Keine.', versteuerung: 'ist',
};
const einstellungen: Einstellungen = { hebesatzProzent: 490, verlustvortragKstCent: 123_456, verlustvortragGewstCent: 123_456, verlustvortragStandJahr: 2024 };

describe('StammdatenFormular', () => {
  it('zeigt die ELSTER-Steuernummer und speichert geänderte Werte', async () => {
    const onSpeichern = vi.fn().mockResolvedValue(undefined);
    render(<StammdatenFormular stammdaten={stammdaten} einstellungen={einstellungen} onSpeichern={onSpeichern} />);
    expect(screen.getByText(/9181081508155/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Straße'), { target: { value: 'Musterweg' } });
    fireEvent.change(screen.getByLabelText('Hebesatz Gewerbesteuer (%)'), { target: { value: '400' } });
    fireEvent.click(screen.getByRole('button', { name: 'Stammdaten speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toMatchObject({ strasse: 'Musterweg', steuernummer: '181/815/08155' });
    expect(onSpeichern.mock.calls[0]![1]).toMatchObject({ hebesatzProzent: 400, verlustvortragKstCent: 123_456 });
  });

  it('meldet eine ungültige Steuernummer und speichert nicht', async () => {
    const onSpeichern = vi.fn();
    render(<StammdatenFormular stammdaten={stammdaten} einstellungen={einstellungen} onSpeichern={onSpeichern} />);
    fireEvent.change(screen.getByLabelText('Steuernummer'), { target: { value: '12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Stammdaten speichern' }));
    expect(await screen.findByText(/Steuernummer in der Form FFF\/BBB\/UUUUP \(Bayern\)/)).toBeTruthy();
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('zeigt Hinweise nach Verlassen des Felds am jeweiligen Feld', () => {
    render(<StammdatenFormular stammdaten={stammdaten} einstellungen={einstellungen} onSpeichern={vi.fn()} />);
    const ustId = screen.getByLabelText('USt-IdNr.');
    fireEvent.change(ustId, { target: { value: 'DE1' } });
    fireEvent.blur(ustId);
    const hinweis = screen.getByText('USt-IdNr. in der Form DE123456789');
    expect(ustId.getAttribute('aria-describedby')).toBe(hinweis.id);
  });

  it('nennt ungültige Steuerparameter am Feld statt als technische Meldung', () => {
    const onSpeichern = vi.fn();
    render(<StammdatenFormular stammdaten={stammdaten} einstellungen={einstellungen} onSpeichern={onSpeichern} />);
    fireEvent.change(screen.getByLabelText('Hebesatz Gewerbesteuer (%)'), { target: { value: 'viel' } });
    fireEvent.change(screen.getByLabelText('Verlustvortrag KSt (€)'), { target: { value: 'abc' } });
    fireEvent.change(screen.getByLabelText('Stand zum 31.12. des Jahres'), { target: { value: '1999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Stammdaten speichern' }));
    expect(screen.getByText('Bitte eine Zahl eingeben')).toBeTruthy();
    expect(screen.getByText('Betrag ungültig, z. B. 1.234,56')).toBeTruthy();
    expect(screen.getByText('Mindestens 2000')).toBeTruthy();
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('rechnet nach Wechsel des Landes in dessen ELSTER-Form um', async () => {
    const onSpeichern = vi.fn().mockResolvedValue(undefined);
    render(<StammdatenFormular stammdaten={stammdaten} einstellungen={einstellungen} onSpeichern={onSpeichern} />);
    fireEvent.change(screen.getByLabelText('Bundesland (Finanzamt)'), { target: { value: 'NW' } });
    expect(screen.getByText(/Form FFF\/BBBB\/UUUP/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Steuernummer'), { target: { value: '133/8150/8159' } });
    expect(screen.getByText(/5133081508159/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stammdaten speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toMatchObject({ bundesland: 'NW', steuernummer: '133/8150/8159' });
  });

  it('bietet die Versteuerungsart an und sendet die Auswahl', async () => {
    const onSpeichern = vi.fn().mockResolvedValue(undefined);
    render(<StammdatenFormular stammdaten={stammdaten} einstellungen={einstellungen} onSpeichern={onSpeichern} />);
    const feld = screen.getByLabelText('Versteuerung') as HTMLSelectElement;
    expect(feld.value).toBe('ist');
    expect(screen.getByText(/Wechsel nur zum Jahreswechsel/)).toBeTruthy();
    fireEvent.change(feld, { target: { value: 'soll' } });
    fireEvent.click(screen.getByRole('button', { name: 'Stammdaten speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toMatchObject({ versteuerung: 'soll' });
  });
});
