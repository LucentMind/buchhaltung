// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SchrittInfo, SteuerHerleitung } from '../api/hooks';
import { SchrittListe } from './SchrittListe';

afterEach(cleanup);

const zeile = (konto: string, seite: 'soll' | 'haben', betragCent: number) => ({ konto, seite, betragCent, steuerschluessel: null, erzeugtDurchSteuer: false });
const schritte: SchrittInfo[] = [
  { schritt: 'afa', status: 'offen', buchungen: [], soll: [{ datum: '2025-12-31', text: 'AfA 2025: Laptop', zeilen: [zeile('4830', 'soll', 33_333), zeile('0490', 'haben', 33_333)] }], hinweis: null },
  { schritt: 'ust', status: 'entfaellt', buchungen: [], soll: [], hinweis: null },
  { schritt: 'rueckstellung', status: 'offen', buchungen: [], soll: [{ datum: '2025-12-31', text: 'Steuerrückstellungen 2025', zeilen: [] }], hinweis: null },
  { schritt: 'ergebnis', status: 'veraltet', buchungen: [], soll: [], hinweis: null },
  { schritt: 'verwendung', status: 'aktuell', buchungen: [], soll: [], hinweis: null },
];
const steuern = { gueltig: true, steuern: { kst: { steuerCent: 9975, solzCent: 549 }, gewst: { steuerCent: 8400 } } } as unknown as SteuerHerleitung;

describe('SchrittListe', () => {
  it('zeigt Status und ruft die Aktionen', () => {
    const onAusfuehren = vi.fn();
    const onRueckstellung = vi.fn();
    render(<SchrittListe schritte={schritte} laeuft={false} steuern={steuern} onAusfuehren={onAusfuehren} onRueckstellung={onRueckstellung} />);
    expect(screen.getByText('AfA 2025: Laptop')).toBeTruthy();
    expect(screen.getAllByText('offen')).toHaveLength(2);
    expect(screen.getByText('entfällt')).toBeTruthy();
    expect(screen.getByText('veraltet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'AfA-Buchungen erzeugen' }));
    expect(onAusfuehren).toHaveBeenCalledWith('afa');
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnisbuchung erneut erzeugen' }));
    expect(onAusfuehren).toHaveBeenCalledWith('ergebnis');
    expect(screen.queryByRole('button', { name: /Umsatzsteuer-Verrechnung/ })).toBeNull();
    expect((screen.getByLabelText('KSt') as HTMLInputElement).value).toBe('99,75');
    fireEvent.change(screen.getByLabelText('GewSt'), { target: { value: '86,10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Beträge überschreiben' }));
    expect(onRueckstellung).toHaveBeenCalledWith({ kstCent: 9975, solzCent: 549, gewstCent: 8610 });
  });

  it('zeigt die Buchungen des nächsten Schritts als Soll/Haben-Tabelle mit Kontonamen', () => {
    render(<SchrittListe schritte={schritte} laeuft={false} steuern={steuern} onAusfuehren={vi.fn()} onRueckstellung={vi.fn()} naechster="afa" kontoNamen={new Map([['4830', 'Abschreibungen auf Sachanlagen'], ['0490', 'Sonstige Betriebsausstattung']])} />);
    expect(screen.getByText('Abschreibungen auf Sachanlagen')).toBeTruthy();
    expect(screen.getAllByText('333,33').length).toBeGreaterThanOrEqual(2);
    expect(document.getElementById('schritt-afa')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'AfA-Buchungen erzeugen' }).className).not.toContain('sekundaer');
    expect(screen.getByRole('button', { name: 'Ergebnisbuchung erneut erzeugen' }).className).toContain('sekundaer');
  });

  it('klappt die Vorschau des neuen nächsten Schritts auf, wenn sich naechster ändert', () => {
    const basis = { laeuft: false, steuern, onAusfuehren: vi.fn(), onRueckstellung: vi.fn() };
    const buchung = [{ datum: '2025-12-31', text: 'Abschluss 2025: GuV', zeilen: [zeile('9990', 'soll', 100), zeile('8000', 'haben', 100)] }];
    const vorher = schritte.map((s) => (s.schritt === 'ergebnis' ? { ...s, status: 'offen' as const, soll: buchung } : s));
    const { rerender } = render(<SchrittListe {...basis} schritte={vorher} naechster="afa" />);
    expect(screen.queryByText('Abschluss 2025: GuV')).toBeNull();
    rerender(<SchrittListe {...basis} schritte={vorher} naechster="ergebnis" />);
    expect(screen.getByText('Abschluss 2025: GuV')).toBeTruthy();
  });

  it('zeigt überschriebene Jahressteuern im Formular und bietet die berechneten Werte an', () => {
    const onZuruecksetzen = vi.fn();
    const ueberschrieben = { ...steuern, ueberschrieben: { kstCent: 12_000, solzCent: 660, gewstCent: 0 } } as SteuerHerleitung;
    render(<SchrittListe schritte={schritte} laeuft={false} steuern={ueberschrieben} onAusfuehren={vi.fn()} onRueckstellung={vi.fn()} onRueckstellungZuruecksetzen={onZuruecksetzen} />);
    expect((screen.getByLabelText('KSt') as HTMLInputElement).value).toBe('120,00');
    expect((screen.getByLabelText('SolZ') as HTMLInputElement).value).toBe('6,60');
    fireEvent.click(screen.getByRole('button', { name: 'Berechnete Werte verwenden' }));
    expect(onZuruecksetzen).toHaveBeenCalled();
  });

  it('bis zum Standjahr gebuchte Rückstellung lässt sich nicht neu erzeugen', () => {
    const bisStandjahr = { ...steuern, gueltig: false } as SteuerHerleitung;
    const mitBuchung = schritte.map((s) => (s.schritt === 'rueckstellung' ? { ...s, status: 'aktuell' as const, soll: [] } : s));
    render(<SchrittListe schritte={mitBuchung} laeuft={false} steuern={bisStandjahr} onAusfuehren={vi.fn()} onRueckstellung={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Steuerrückstellungen/ })).toBeNull();
  });

  it('ohne Überschreibung gibt es keinen Knopf für die berechneten Werte', () => {
    render(<SchrittListe schritte={schritte} laeuft={false} steuern={steuern} onAusfuehren={vi.fn()} onRueckstellung={vi.fn()} onRueckstellungZuruecksetzen={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Berechnete Werte verwenden' })).toBeNull();
  });
});
