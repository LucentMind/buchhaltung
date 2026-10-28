// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Konto } from '@buchhaltung/shared';
import { ZeilenEditor, entwurfZuZeilen, leereZeile, summen, zeilenZuEntwurf } from './ZeilenEditor';

afterEach(cleanup);

const konten: Konto[] = [
  { id: 1, nummer: '1200', name: 'Bank', typ: 'aktiv', taxonomiePosition: null, aktiv: true },
  { id: 2, nummer: '1360', name: 'Geldtransit', typ: 'aktiv', taxonomiePosition: null, aktiv: true },
];

describe('entwurfZuZeilen und summen', () => {
  it('prüft Konto, Betrag und Ausgleich', () => {
    expect(entwurfZuZeilen([leereZeile()]).fehler).toMatch(/zwei Zeilen/);
    expect(entwurfZuZeilen([{ konto: '', seite: 'soll', betrag: '1', steuerschluessel: '' }, { konto: '1200', seite: 'haben', betrag: '1', steuerschluessel: '' }]).fehler).toBe('Zeile 1: Konto wählen');
    expect(entwurfZuZeilen([{ konto: '1360', seite: 'soll', betrag: 'abc', steuerschluessel: '' }, { konto: '1200', seite: 'haben', betrag: '1', steuerschluessel: '' }]).fehler).toBe('Zeile 1: Betrag ungültig');
    expect(entwurfZuZeilen([{ konto: '1360', seite: 'soll', betrag: '100', steuerschluessel: '' }, { konto: '1200', seite: 'haben', betrag: '90', steuerschluessel: '' }]).fehler).toBe('Soll und Haben weichen um 10,00 € ab');
    const ok = entwurfZuZeilen([{ konto: '1360', seite: 'soll', betrag: '100', steuerschluessel: '' }, { konto: '1200', seite: 'haben', betrag: '100,00', steuerschluessel: 'KEIN' }]);
    expect(ok.fehler).toBeNull();
    expect(ok.zeilen).toEqual([
      { konto: '1360', seite: 'soll', betragCent: 10_000, steuerschluessel: null, erzeugtDurchSteuer: false },
      { konto: '1200', seite: 'haben', betragCent: 10_000, steuerschluessel: 'KEIN', erzeugtDurchSteuer: false },
    ]);
    expect(summen([{ konto: '1360', seite: 'soll', betrag: '100', steuerschluessel: '' }, { konto: '', seite: 'haben', betrag: 'x', steuerschluessel: '' }])).toEqual({ sollCent: 10_000, habenCent: 0, differenzCent: 10_000 });
    expect(zeilenZuEntwurf([{ konto: '1200', seite: 'haben', betragCent: 3490, steuerschluessel: null }])).toEqual([{ konto: '1200', seite: 'haben', betrag: '34,90', steuerschluessel: '' }]);
  });
});

describe('ZeilenEditor', () => {
  it('zeigt die Differenz, meldet Änderungen und fügt Zeilen auf der kleineren Seite an', () => {
    const onChange = vi.fn();
    const zeilen = [
      { konto: '1360', seite: 'soll' as const, betrag: '100,00', steuerschluessel: '' as const },
      { konto: '1200', seite: 'haben' as const, betrag: '90,00', steuerschluessel: '' as const },
    ];
    render(<ZeilenEditor konten={konten} zeilen={zeilen} onChange={onChange} />);
    expect(screen.getByTestId('zeilen-differenz').textContent).toBe('Differenz 10,00 €');
    fireEvent.change(screen.getByLabelText('Haben Zeile 2'), { target: { value: '100,00' } });
    expect(onChange).toHaveBeenCalledWith([zeilen[0], { ...zeilen[1], betrag: '100,00' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Zeile hinzufügen' }));
    expect(onChange).toHaveBeenLastCalledWith([...zeilen, leereZeile('haben')]);
    fireEvent.click(screen.getByRole('button', { name: 'Zeile 1 entfernen' }));
    expect(onChange).toHaveBeenLastCalledWith([zeilen[1]]);
  });

  it('zeigt den Betrag in der Spalte seiner Seite und wechselt die Seite beim Eintragen in die andere Spalte', () => {
    const onChange = vi.fn();
    const zeilen = [{ konto: '1360', seite: 'soll' as const, betrag: '100,00', steuerschluessel: '' as const }];
    render(<ZeilenEditor konten={konten} zeilen={zeilen} onChange={onChange} />);
    expect((screen.getByLabelText('Soll Zeile 1') as HTMLInputElement).value).toBe('100,00');
    expect((screen.getByLabelText('Haben Zeile 1') as HTMLInputElement).value).toBe('');
    fireEvent.change(screen.getByLabelText('Haben Zeile 1'), { target: { value: '50' } });
    expect(onChange).toHaveBeenCalledWith([{ ...zeilen[0], seite: 'haben', betrag: '50' }]);
  });

  it('markiert Steuerzeilen und behält die Markierung beim Speichern', () => {
    const entwurf = zeilenZuEntwurf([
      { konto: '4806', seite: 'soll', betragCent: 1_800, steuerschluessel: 'RC19_DRITT' },
      { konto: '1577', seite: 'soll', betragCent: 342, steuerschluessel: null, erzeugtDurchSteuer: true },
      { konto: '1787', seite: 'haben', betragCent: 342, steuerschluessel: null, erzeugtDurchSteuer: true },
      { konto: '1200', seite: 'haben', betragCent: 1_800, steuerschluessel: null },
    ]);
    expect(entwurf[1]).toMatchObject({ automatisch: true });
    expect(entwurf[0]).not.toHaveProperty('automatisch');
    expect(entwurfZuZeilen(entwurf).zeilen.map((z) => z.erzeugtDurchSteuer)).toEqual([false, true, true, false]);
    render(<ZeilenEditor konten={konten} zeilen={entwurf} onChange={vi.fn()} />);
    expect(screen.getAllByText('Steuer · automatisch')).toHaveLength(2);
    expect(screen.queryByLabelText('Steuerschlüssel Zeile 2')).toBeNull();
    expect((screen.getByLabelText('Steuerschlüssel Zeile 1') as HTMLSelectElement).value).toBe('RC19_DRITT');
  });
});
