// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dateizone } from './Dateizone';

afterEach(cleanup);

describe('Dateizone', () => {
  it('nimmt Dateien per Ziehen und per Auswahl an', () => {
    const onDatei = vi.fn();
    const datei = new File(['a;b'], 'umsaetze.csv', { type: 'text/csv' });
    const { container } = render(<Dateizone label="CSV-Datei der Bank" accept=".csv" beschreibung="CSV der Bank" datei={null} onDatei={onDatei} />);
    fireEvent.drop(container.querySelector('.dateizone')!, { dataTransfer: { files: [datei] } });
    expect(onDatei).toHaveBeenCalledWith(datei);
    fireEvent.change(screen.getByLabelText('CSV-Datei der Bank'), { target: { files: [datei] } });
    expect(onDatei).toHaveBeenCalledTimes(2);
  });

  it('zeigt den Namen der gewählten Datei', () => {
    render(<Dateizone label="CSV" accept=".csv" beschreibung="CSV der Bank" datei={new File([''], 'umsaetze.csv')} onDatei={vi.fn()} />);
    expect(screen.getByText('umsaetze.csv')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'andere Datei wählen' })).toBeTruthy();
  });
});
