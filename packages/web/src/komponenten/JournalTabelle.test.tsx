// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Buchung } from '@buchhaltung/shared';
import { MemoryRouter } from 'react-router-dom';
import { JournalTabelle } from './JournalTabelle';

afterEach(cleanup);

const buchung = (felder: Partial<Buchung>): Buchung => ({
  id: 1, jahr: 2025, datum: '2025-03-31', belegnummer: 'B-1', text: 'Bankgebühren', herkunft: 'manuell', abschlussSchritt: null, stornoFuerId: null, notiz: null,
  zeilen: [
    { id: 1, konto: '4970', kontoName: 'Nebenkosten des Geldverkehrs', seite: 'soll', betragCent: 3490, steuerschluessel: null, erzeugtDurchSteuer: false },
    { id: 2, konto: '1200', kontoName: 'Bank', seite: 'haben', betragCent: 3490, steuerschluessel: null, erzeugtDurchSteuer: false },
  ],
  ...felder,
});
const ohne = () => {};
const aktionen = (beleg: string) =>
  ['Bearbeiten', 'Stornieren', 'Löschen'].map((a) => screen.getByRole('button', { name: `${a} ${beleg}` }) as HTMLButtonElement);

describe('JournalTabelle', () => {
  it('sperrt Bearbeiten, Stornieren und Löschen nur für Abschlussbuchungen', () => {
    const buchungen = [buchung({ id: 1 }), buchung({ id: 2, belegnummer: 'A-1', text: 'Abschreibung 2025', herkunft: 'abschluss', abschlussSchritt: 'afa' })];
    render(<JournalTabelle buchungen={buchungen} gesperrt={false} onBearbeiten={ohne} onStorno={ohne} onLoeschen={ohne} />);
    expect(aktionen('A-1').map((k) => k.disabled)).toEqual([true, true, true]);
    expect(aktionen('B-1').map((k) => k.disabled)).toEqual([false, false, false]);
  });

  it('ruft die Aktionen über die Zeilensymbole', () => {
    const onLoeschen = vi.fn();
    render(<JournalTabelle buchungen={[buchung({})]} gesperrt={false} onBearbeiten={ohne} onStorno={ohne} onLoeschen={onLoeschen} />);
    fireEvent.click(aktionen('B-1')[2]!);
    expect(onLoeschen).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });

  it('zeigt Belege nur an erfassten Buchungen (Abschlussbuchungen werden neu erzeugt)', () => {
    const buchungen = [
      buchung({ id: 1 }),
      buchung({ id: 2, belegnummer: 'A-1', text: 'Abschreibung 2025', herkunft: 'abschluss', abschlussSchritt: 'afa' }),
      buchung({ id: 3, belegnummer: 'M-1', text: 'Ergebnisübernahme 2024', herkunft: 'migration', abschlussSchritt: 'ergebnis' }),
    ];
    render(<JournalTabelle buchungen={buchungen} gesperrt={false} onBearbeiten={ohne} onStorno={ohne} onLoeschen={ohne} renderBelege={(b) => <span>Belege von {b.belegnummer}</span>} />);
    fireEvent.click(screen.getByRole('button', { name: 'Bankgebühren' }));
    expect(screen.getByText('Belege von B-1')).toBeTruthy();
    expect(screen.getByText('Nebenkosten des Geldverkehrs')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Abschreibung 2025' }));
    expect(screen.queryByText('Belege von A-1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnisübernahme 2024' }));
    expect(screen.queryByText('Belege von M-1')).toBeNull();
  });

  it('gruppiert nach Monat mit Summen und zeigt weitere Konten als Zusatzzahl', () => {
    const aufgeteilt = buchung({
      id: 2, datum: '2025-04-30', belegnummer: 'B-2', text: 'Muster Abo',
      zeilen: [
        { id: 3, konto: '4806', kontoName: 'Wartung', seite: 'soll', betragCent: 18_160, steuerschluessel: 'RC19_DRITT', erzeugtDurchSteuer: false },
        { id: 4, konto: '4970', kontoName: 'Nebenkosten', seite: 'soll', betragCent: 270, steuerschluessel: null, erzeugtDurchSteuer: false },
        { id: 5, konto: '1200', kontoName: 'Bank', seite: 'haben', betragCent: 18_430, steuerschluessel: null, erzeugtDurchSteuer: false },
      ],
    });
    render(<JournalTabelle buchungen={[buchung({}), aufgeteilt]} gesperrt={false} onBearbeiten={ohne} onStorno={ohne} onLoeschen={ohne} />);
    expect(screen.getByText('April 2025')).toBeTruthy();
    expect(screen.getByText('März 2025')).toBeTruthy();
    expect(screen.getAllByTitle('Ausgaben').map((s) => s.textContent)).toEqual(['Ausgaben 184,30 €', 'Ausgaben 34,90 €']);
    const zeile = screen.getByRole('button', { name: 'Muster Abo' }).closest('tr')!;
    const weitere = within(zeile).getByRole('button', { name: '1 weitere Soll-Konten: 4970' });
    expect(weitere.textContent).toBe('+1');
    expect(weitere.getAttribute('title')).toBe('4970 Nebenkosten · 2,70 €');
    fireEvent.click(weitere);
    expect(screen.getByRole('button', { name: 'Muster Abo' }).getAttribute('aria-expanded')).toBe('true');
    expect(within(zeile).getByText('§ 13b Drittland')).toBeTruthy();
    expect(within(zeile).getByText('184,30 €')).toBeTruthy();
  });

  it('klappt die markierte Buchung auf und hebt sie hervor', () => {
    render(<JournalTabelle buchungen={[buchung({})]} gesperrt={false} onBearbeiten={ohne} onStorno={ohne} onLoeschen={ohne} markiertId={1} />);
    const knopf = screen.getByRole('button', { name: 'Bankgebühren' });
    expect(knopf.getAttribute('aria-expanded')).toBe('true');
    expect(knopf.closest('tr')!.className).toContain('markiert');
  });

  it('hebt die markierte Buchung hervor', () => {
    const b = buchung({ id: 5, text: 'Markierte Buchung' });
    render(<JournalTabelle buchungen={[buchung({ id: 4, text: 'Andere Buchung' }), b]} gesperrt={false} onBearbeiten={() => {}} onStorno={() => {}} onLoeschen={() => {}} markiertId={b.id} />);
    expect(screen.getByText(b.text).closest('tr')?.className).toContain('markiert');
    expect(screen.getByText('Andere Buchung').closest('tr')?.className).not.toContain('markiert');
  });

  it('verweist bei Rechnungsbuchungen auf die Seite Rechnungen und sperrt die Änderungen', () => {
    const buchungen = [buchung({ id: 1 }), buchung({ id: 2, belegnummer: 'R-1', text: 'Kundenfirma GmbH · R-00012' })];
    render(
      <MemoryRouter>
        <JournalTabelle buchungen={buchungen} gesperrt={false} onBearbeiten={ohne} onStorno={ohne} onLoeschen={ohne} rechnungsbezug={[{ buchungId: 2, rechnungId: 9, nummer: 'R-00012' }]} />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'Rechnung R-00012' });
    expect(link.getAttribute('href')).toBe('/rechnungen');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(aktionen('R-1').map((k) => [k.disabled, k.title])).toEqual([[true, 'Änderungen über die Seite Rechnungen'], [true, 'Änderungen über die Seite Rechnungen'], [true, 'Änderungen über die Seite Rechnungen']]);
    expect(aktionen('B-1').map((k) => k.disabled)).toEqual([false, false, false]);
    fireEvent.click(screen.getByRole('button', { name: 'Kundenfirma GmbH · R-00012' }));
    const detail = screen.getByText('Herkunft: manuell', { exact: false }).closest('.detail')!;
    expect((within(detail as HTMLElement).getByRole('button', { name: /Bearbeiten/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(detail as HTMLElement).getByRole('button', { name: /Stornieren/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('zeigt Buchungen nur mit Guthabenbezug als Kundenguthaben und sperrt sie ebenfalls', () => {
    render(
      <MemoryRouter>
        <JournalTabelle buchungen={[buchung({ id: 2, belegnummer: 'G-1', text: 'Erstattung Kundenfirma' })]} gesperrt={false} onBearbeiten={ohne} onStorno={ohne} onLoeschen={ohne} rechnungsbezug={[{ buchungId: 2, rechnungId: null, nummer: null }]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Kundenguthaben' }).getAttribute('href')).toBe('/rechnungen');
    expect(aktionen('G-1').map((k) => k.disabled)).toEqual([true, true, true]);
  });

  it('zeigt das Projekt als Chip und hängt in der Aufklappzeile um', () => {
    const onProjekt = vi.fn();
    const projekte = [{ id: 3, name: 'Alpha', kuerzel: 'AL', ton: 1, beschreibung: '', status: 'aktiv' as const, startDatum: '2025-01-01', endeDatum: null }];
    const b = { ...buchung({}), projektId: 3 };
    render(
      <MemoryRouter>
        <JournalTabelle buchungen={[b]} gesperrt={false} onBearbeiten={ohne} onStorno={ohne} onLoeschen={ohne} projekte={projekte} guvKonten={new Set(b.zeilen.map((z) => z.konto))} onProjekt={onProjekt} />
      </MemoryRouter>,
    );
    expect(screen.getByTitle('Alpha').textContent).toBe('AL');
    fireEvent.click(screen.getByRole('button', { name: b.text }));
    fireEvent.change(screen.getByLabelText(`Projekt ${b.belegnummer}`), { target: { value: '' } });
    expect(onProjekt).toHaveBeenCalledWith(b, null);
  });
});
