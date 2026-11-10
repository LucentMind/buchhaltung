// @vitest-environment jsdom
import type { Artikel, Kunde, RechnungDetail } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RechnungEditor } from './RechnungEditor';
import { leererEntwurf } from './rechnungHelfer';

afterEach(cleanup);

const kunden = [{ id: 1, nummer: 'K-00001', name: 'Kundenfirma GmbH', aktiv: true, standardProjektId: 3 }] as Kunde[];
const artikel = [{ id: 7, nummer: 'A-00001', name: 'Beratung', einheit: 'HUR', preisCent: 8_000, preisBrutto: false, steuersatz: 19, befreiungsgrund: '', erloeskonto: '8400', aktiv: true }] as Artikel[];

describe('RechnungEditor', () => {
  it('übernimmt Artikel, liest deutsche Zahlen und speichert Cent und Tausendstel', async () => {
    const speichern = vi.fn(async () => ({}) as RechnungDetail);
    render(<RechnungEditor start={leererEntwurf(1, '2026-11-02')} kunden={kunden} artikel={artikel} onSpeichern={speichern} />);
    fireEvent.click(screen.getByRole('button', { name: 'Position hinzufügen' }));
    fireEvent.change(screen.getByLabelText('Artikel 1'), { target: { value: '7' } });
    expect((screen.getByLabelText('Text 1') as HTMLInputElement).value).toBe('Beratung');
    expect((screen.getByLabelText('Preis 1') as HTMLInputElement).value).toBe('80,00');
    fireEvent.change(screen.getByLabelText('Menge 1'), { target: { value: '16,5' } });
    fireEvent.change(screen.getByLabelText('Preis 1'), { target: { value: '1.280,50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(speichern).toHaveBeenCalledTimes(1));
    expect((speichern.mock.calls[0] as unknown[])[0]).toMatchObject({ positionen: [{ artikelId: 7, text: 'Beratung', einheit: 'HUR', mengeMilli: 16_500, preisCent: 128_050, steuersatz: 19 }] });
  });

  it('belegt das Projekt mit dem Standardprojekt des Kunden vor und sendet die Wahl', async () => {
    const projekte = [
      { id: 3, name: 'Alpha', kuerzel: 'AL', ton: 1, beschreibung: '', status: 'aktiv' as const, startDatum: '2025-01-01', endeDatum: null },
      { id: 4, name: 'Beta', kuerzel: 'BE', ton: 2, beschreibung: '', status: 'aktiv' as const, startDatum: '2025-01-01', endeDatum: null },
    ];
    const speichern = vi.fn(async () => ({}) as RechnungDetail);
    render(<RechnungEditor start={leererEntwurf(1, '2026-11-02')} kunden={kunden} artikel={artikel} projekte={projekte} onSpeichern={speichern} />);
    const wahl = screen.getByLabelText('Projekt') as HTMLSelectElement;
    expect(wahl.value).toBe('3');
    fireEvent.change(wahl, { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Betreff'), { target: { value: 'Workshop' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(speichern).toHaveBeenCalledTimes(1));
    expect((speichern.mock.calls[0] as unknown[])[0]).toMatchObject({ projektId: 4 });
  });

  const projekt = (id: number, status: 'aktiv' | 'ruhend') => ({ id, name: `P${id}`, kuerzel: `P${id}`, ton: 1, beschreibung: '', status, startDatum: '2025-01-01', endeDatum: null });

  it('belegt ein ruhendes Standardprojekt des Kunden nicht vor (Allgemein)', async () => {
    const speichern = vi.fn(async () => ({}) as RechnungDetail);
    render(<RechnungEditor start={leererEntwurf(1, '2026-11-02')} kunden={kunden} artikel={artikel} projekte={[projekt(3, 'ruhend')]} onSpeichern={speichern} />);
    expect((screen.getByLabelText('Projekt') as HTMLSelectElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(speichern).toHaveBeenCalledTimes(1));
    expect((speichern.mock.calls[0] as unknown[])[0]).toMatchObject({ projektId: null });
  });

  it('behält bei einem vorhandenen Entwurf ohne Projekt null und sendet es', async () => {
    const speichern = vi.fn(async () => ({}) as RechnungDetail);
    render(<RechnungEditor start={{ ...leererEntwurf(1, '2026-11-02'), projektId: null }} kunden={kunden} artikel={artikel} projekte={[projekt(3, 'aktiv')]} onSpeichern={speichern} />);
    expect((screen.getByLabelText('Projekt') as HTMLSelectElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(speichern).toHaveBeenCalledTimes(1));
    expect((speichern.mock.calls[0] as unknown[])[0]).toMatchObject({ projektId: null });
  });

  it('übernimmt beim Kundenwechsel das aktive Standardprojekt des neuen Kunden', () => {
    const zwei = [{ ...kunden[0]!, standardProjektId: null }, { id: 2, nummer: 'K-00002', name: 'Zweitkunde', aktiv: true, standardProjektId: 4 }] as Kunde[];
    render(<RechnungEditor start={leererEntwurf(1, '2026-11-02')} kunden={zwei} artikel={artikel} projekte={[projekt(3, 'aktiv'), projekt(4, 'aktiv')]} onSpeichern={vi.fn()} />);
    expect((screen.getByLabelText('Projekt') as HTMLSelectElement).value).toBe('');
    fireEvent.change(screen.getByLabelText('Kunde'), { target: { value: '2' } });
    expect((screen.getByLabelText('Projekt') as HTMLSelectElement).value).toBe('4');
  });

  it('zeigt Fehler beim Speichern und ruft Festschreiben nur nach erfolgreichem Speichern', async () => {
    const speichern = vi.fn().mockRejectedValueOnce(new Error('Speichern abgelehnt')).mockResolvedValue({});
    const festschreiben = vi.fn();
    render(<RechnungEditor start={leererEntwurf(1, '2026-11-02')} kunden={kunden} artikel={artikel} onSpeichern={speichern} onFestschreiben={festschreiben} />);
    fireEvent.click(screen.getByRole('button', { name: 'Festschreiben …' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(festschreiben).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Festschreiben …' }));
    await waitFor(() => expect(festschreiben).toHaveBeenCalledTimes(1));
  });

  it('weist beim Wechsel der Preisart mit Positionen darauf hin, dass nicht umgerechnet wird', () => {
    render(<RechnungEditor start={leererEntwurf(1, '2026-11-02')} kunden={kunden} artikel={artikel} onSpeichern={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Preise'), { target: { value: 'brutto' } });
    expect(screen.queryByText(/nicht umgerechnet/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Preise'), { target: { value: 'netto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Position hinzufügen' }));
    fireEvent.change(screen.getByLabelText('Preise'), { target: { value: 'brutto' } });
    expect(screen.getByText(/nicht umgerechnet/)).toBeTruthy();
  });
});
