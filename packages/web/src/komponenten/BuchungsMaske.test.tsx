// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Buchung, BuchungEingabe, Konto, Projekt, Vorlage } from '@buchhaltung/shared';
import { BuchungsMaske } from './BuchungsMaske';

afterEach(cleanup);

const konten: Konto[] = [
  { id: 1, nummer: '1200', name: 'Bank', typ: 'aktiv', taxonomiePosition: null, aktiv: true },
  { id: 2, nummer: '0027', name: 'EDV-Software', typ: 'aktiv', taxonomiePosition: null, aktiv: true },
  { id: 3, nummer: '4970', name: 'Nebenkosten des Geldverkehrs', typ: 'aufwand', taxonomiePosition: null, aktiv: true },
  { id: 4, nummer: '1360', name: 'Geldtransit', typ: 'aktiv', taxonomiePosition: null, aktiv: true },
  { id: 5, nummer: '1780', name: 'Umsatzsteuer-Vorauszahlungen', typ: 'steuer', taxonomiePosition: null, aktiv: true },
];

const projekte: Projekt[] = [
  { id: 1, name: 'Alpha', kuerzel: 'AL', ton: 1, beschreibung: '', status: 'aktiv', startDatum: '2025-01-01', endeDatum: null },
  { id: 2, name: 'Beta', kuerzel: 'BE', ton: 2, beschreibung: '', status: 'beendet', startDatum: '2025-01-01', endeDatum: '2025-12-31' },
];

describe('BuchungsMaske', () => {
  it('übernimmt eine Vorbelegung', () => {
    render(<BuchungsMaske konten={konten} jahr={2026} vorbelegung={{ datum: '2026-04-09', text: 'USt-Vorauszahlung 03/2026', betrag: '19,00', richtung: 'ausgabe', gegenkonto: '1780' }} onSpeichern={async () => {}} />);
    expect((screen.getByLabelText('Datum') as HTMLInputElement).value).toBe('2026-04-09');
    expect((screen.getByLabelText('Text') as HTMLInputElement).value).toBe('USt-Vorauszahlung 03/2026');
    expect((screen.getByLabelText('Betrag brutto') as HTMLInputElement).value).toBe('19,00');
    expect((screen.getByLabelText('Gegenkonto') as HTMLSelectElement).value).toBe('1780');
  });

  it('zeigt die Split-Vorschau mit Netto und Vorsteuer', () => {
    render(<BuchungsMaske konten={konten} jahr={2025} onSpeichern={async () => {}} />);
    fireEvent.change(screen.getByLabelText('Betrag brutto'), { target: { value: '143,51' } });
    fireEvent.change(screen.getByLabelText('Gegenkonto'), { target: { value: '0027' } });
    fireEvent.change(screen.getByLabelText('Steuerschlüssel'), { target: { value: 'VST19' } });
    const vorschau = screen.getByTestId('split-vorschau');
    expect(vorschau.textContent).toContain('0027');
    expect(vorschau.textContent).toContain('120,60');
    expect(vorschau.textContent).toContain('1576');
    expect(vorschau.textContent).toContain('22,91');
    expect(vorschau.textContent).toContain('143,51');
    expect(vorschau.textContent).toContain('automatisch');
  });

  it('beschriftet den Betrag bei selbstberechnenden Schlüsseln (Erwerb, Reverse Charge EU/Drittland) als netto, sonst als brutto', () => {
    render(<BuchungsMaske konten={konten} jahr={2025} onSpeichern={async () => {}} />);
    expect(screen.getByLabelText('Betrag brutto')).toBeTruthy();
    for (const code of ['IGE19', 'RC19_EU', 'RC19_DRITT']) {
      fireEvent.change(screen.getByLabelText('Steuerschlüssel'), { target: { value: code } });
      expect(screen.getByLabelText('Betrag netto'), code).toBeTruthy();
      expect(screen.queryByLabelText('Betrag brutto'), code).toBeNull();
    }
    fireEvent.change(screen.getByLabelText('Steuerschlüssel'), { target: { value: 'VST19' } });
    expect(screen.getByLabelText('Betrag brutto')).toBeTruthy();
  });

  it('übergibt beim Speichern eine einfache Eingabe in Cent', async () => {
    const onSpeichern = vi.fn(async (_eingabe: BuchungEingabe) => {});
    render(<BuchungsMaske konten={konten} jahr={2025} onSpeichern={onSpeichern} />);
    fireEvent.change(screen.getByLabelText('Datum'), { target: { value: '2025-03-31' } });
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Bankgebühren' } });
    fireEvent.change(screen.getByLabelText('Betrag brutto'), { target: { value: '34,90' } });
    fireEvent.change(screen.getByLabelText('Gegenkonto'), { target: { value: '4970' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Buchen' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toEqual({
      art: 'einfach', vorlageId: null, datum: '2025-03-31', text: 'Bankgebühren', richtung: 'ausgabe', bruttoCent: 3490,
      finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN',
    });
  });

  it('zeigt einen Fehler bei unlesbarem Betrag und speichert nicht', async () => {
    const onSpeichern = vi.fn(async () => {});
    render(<BuchungsMaske konten={konten} jahr={2025} onSpeichern={onSpeichern} />);
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText('Betrag brutto'), { target: { value: 'abc' } });
    fireEvent.change(screen.getByLabelText('Gegenkonto'), { target: { value: '4970' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Buchen' }).closest('form')!);
    expect(await screen.findByText('Betrag ungültig, z. B. 1.234,56')).toBeTruthy();
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('Mehrzeilen-Modus übergibt eine manuelle Buchung', async () => {
    const onSpeichern = vi.fn(async (_eingabe: BuchungEingabe) => {});
    render(<BuchungsMaske konten={konten} jahr={2025} onSpeichern={onSpeichern} />);
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Geldtransit' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Mehrzeilig' }));
    expect(screen.queryByLabelText('Betrag brutto')).toBeNull();
    fireEvent.change(screen.getByLabelText('Konto Zeile 1'), { target: { value: '1360' } });
    fireEvent.change(screen.getByLabelText('Soll Zeile 1'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Konto Zeile 2'), { target: { value: '1200' } });
    fireEvent.change(screen.getByLabelText('Haben Zeile 2'), { target: { value: '500' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Buchen' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toEqual({
      art: 'manuell', datum: '2025-01-01', text: 'Geldtransit',
      zeilen: [
        { konto: '1360', seite: 'soll', betragCent: 50_000, steuerschluessel: null, erzeugtDurchSteuer: false },
        { konto: '1200', seite: 'haben', betragCent: 50_000, steuerschluessel: null, erzeugtDurchSteuer: false },
      ],
    });
  });

  it('Vorlage füllt die Felder und sendet die vorlageId', async () => {
    const onSpeichern = vi.fn(async (_eingabe: BuchungEingabe) => {});
    const vorlagen: Vorlage[] = [{ id: 7, name: 'Bankgebühren', textMuster: 'Bankgebühren Monat', gegenkonto: '4970', gegenkontoName: 'Nebenkosten des Geldverkehrs', finanzkonto: '1200', finanzkontoName: 'Bank', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: null, projektId: null }];
    render(<BuchungsMaske konten={konten} jahr={2025} vorlagen={vorlagen} onSpeichern={onSpeichern} />);
    fireEvent.change(screen.getByLabelText('Vorlage'), { target: { value: '7' } });
    expect((screen.getByLabelText('Text') as HTMLInputElement).value).toBe('Bankgebühren Monat');
    expect((screen.getByLabelText('Gegenkonto') as HTMLSelectElement).value).toBe('4970');
    fireEvent.change(screen.getByLabelText('Betrag brutto'), { target: { value: '34,90' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Buchen' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toMatchObject({ art: 'einfach', gegenkonto: '4970', bruttoCent: 3490, vorlageId: 7 });
  });

  it('öffnet eine manuelle Buchung mit zwei Zeilen im Mehrzeilen-Modus', () => {
    const vorlage: Buchung = {
      id: 9, jahr: 2025, datum: '2025-06-30', belegnummer: 'B-9', text: 'Umbuchung Software', herkunft: 'manuell', abschlussSchritt: null, stornoFuerId: null, notiz: null,
      zeilen: [
        { id: 1, konto: '0027', kontoName: 'EDV-Software', seite: 'soll', betragCent: 50_000, steuerschluessel: null, erzeugtDurchSteuer: false },
        { id: 2, konto: '4970', kontoName: 'Nebenkosten des Geldverkehrs', seite: 'haben', betragCent: 50_000, steuerschluessel: null, erzeugtDurchSteuer: false },
      ],
    };
    const vorlagen: Vorlage[] = [{ id: 7, name: 'Bankgebühren', textMuster: '', gegenkonto: '4970', gegenkontoName: '', finanzkonto: '1200', finanzkontoName: '', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: null, projektId: null }];
    render(<BuchungsMaske konten={konten} jahr={2025} vorlage={vorlage} vorlagen={vorlagen} onSpeichern={async () => {}} />);
    expect(screen.getByRole('radio', { name: 'Mehrzeilig' }).getAttribute('aria-checked')).toBe('true');
    // Beim Bearbeiten gibt es keine Vorlagenwahl.
    expect(screen.queryByLabelText('Vorlage')).toBeNull();
    expect(screen.queryByLabelText('Betrag brutto')).toBeNull();
    expect((screen.getByLabelText('Konto Zeile 1') as HTMLSelectElement).value).toBe('0027');
    expect((screen.getByLabelText('Konto Zeile 2') as HTMLSelectElement).value).toBe('4970');
  });

  it('hängt nach dem Buchen den gewählten Beleg an', async () => {
    const onSpeichern = vi.fn().mockResolvedValue({ id: 42 });
    const onBelegAnhaengen = vi.fn().mockResolvedValue(undefined);
    render(<BuchungsMaske konten={konten} jahr={2025} onSpeichern={onSpeichern} onBelegAnhaengen={onBelegAnhaengen} />);
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Bankgebühren' } });
    fireEvent.change(screen.getByLabelText('Betrag brutto'), { target: { value: '34,90' } });
    fireEvent.change(screen.getByLabelText('Gegenkonto'), { target: { value: '4970' } });
    const datei = new File(['%PDF-'], 'auszug.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Beleg (PDF, PNG, JPG)'), { target: { files: [datei] } });
    fireEvent.click(screen.getByRole('button', { name: 'Buchen' }));
    await waitFor(() => expect(onBelegAnhaengen).toHaveBeenCalledWith(42, datei));
  });

  it('übernimmt Finanzkonto und Steuerschlüssel aus der Vorbelegung (Belegeingang)', async () => {
    const onSpeichern = vi.fn(async () => ({ id: 9 }) as unknown as Buchung);
    render(<BuchungsMaske konten={konten} jahr={2026} vorbelegung={{ datum: '2025-03-03', text: 'Muster Software · Rechnung R-1', betrag: '119,00', richtung: 'ausgabe', finanzkonto: '1360', gegenkonto: '4970', steuerschluessel: 'VST19' }} onSpeichern={onSpeichern} />);
    expect((screen.getByLabelText('Finanzkonto') as HTMLSelectElement).value).toBe('1360');
    expect((screen.getByLabelText('Steuerschlüssel') as HTMLSelectElement).value).toBe('VST19');
    fireEvent.click(screen.getByRole('button', { name: 'Buchen' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledWith(expect.objectContaining({ art: 'einfach', datum: '2025-03-03', bruttoCent: 11_900, finanzkonto: '1360', gegenkonto: '4970', steuerschluessel: 'VST19' })));
  });

  it('bietet das Sammelkonto 9990 nicht als Gegenkonto an', () => {
    const mitSammelkonto: Konto[] = [...konten, { id: 6, nummer: '9990', name: 'Sammelkonto Jahresergebnis', typ: 'eigenkapital_ergebnis', taxonomiePosition: null, aktiv: true }];
    render(<BuchungsMaske konten={mitSammelkonto} jahr={2025} onSpeichern={async () => {}} />);
    const optionen = [...(screen.getByLabelText('Gegenkonto') as HTMLSelectElement).options].map((o) => o.value);
    expect(optionen).not.toContain('9990');
    expect(optionen).toContain('4970');
  });

  it('Projekt: erst mit Erfolgskonto wählbar, nur aktive Projekte, wird mitgesendet', async () => {
    const onSpeichern = vi.fn(async (_eingabe: BuchungEingabe) => {});
    render(<BuchungsMaske konten={konten} jahr={2025} projekte={projekte} onSpeichern={onSpeichern} />);
    const wahl = screen.getByLabelText('Projekt') as HTMLSelectElement;
    expect(wahl.disabled).toBe(true);
    expect([...wahl.options].map((o) => o.text)).toEqual(['Allgemein', 'AL · Alpha']);
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Gebühr' } });
    fireEvent.change(screen.getByLabelText('Betrag brutto'), { target: { value: '5,00' } });
    fireEvent.change(screen.getByLabelText('Gegenkonto'), { target: { value: '4970' } });
    expect(wahl.disabled).toBe(false);
    fireEvent.change(wahl, { target: { value: '1' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Buchen' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toMatchObject({ projektId: 1 });
  });

  it('Projekt: beim Bearbeiten bleibt ein beendetes Projekt sichtbar; ohne Erfolgskonto wird null gesendet', async () => {
    const onSpeichern = vi.fn(async (_eingabe: BuchungEingabe) => {});
    const b: Buchung = {
      id: 9, jahr: 2025, datum: '2025-03-01', belegnummer: '2025-03-001', text: 'Gebühr', herkunft: 'manuell', abschlussSchritt: null, stornoFuerId: null, notiz: null, projektId: 2,
      zeilen: [
        { id: 1, konto: '4970', kontoName: 'Nebenkosten', seite: 'soll', betragCent: 500, steuerschluessel: null, erzeugtDurchSteuer: false },
        { id: 2, konto: '1200', kontoName: 'Bank', seite: 'haben', betragCent: 500, steuerschluessel: null, erzeugtDurchSteuer: false },
      ],
    };
    render(<BuchungsMaske konten={konten} jahr={2025} vorlage={b} projekte={projekte} onSpeichern={onSpeichern} />);
    const wahl = screen.getByLabelText('Projekt') as HTMLSelectElement;
    expect(wahl.value).toBe('2');
    expect([...wahl.options].map((o) => o.text)).toContain('BE · Beta (beendet)');
    fireEvent.change(screen.getByLabelText('Gegenkonto'), { target: { value: '1360' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Änderung speichern' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toMatchObject({ projektId: null });
  });

  it('Projekt: Vorlage mit aktivem Projekt setzt es, mit beendetem Projekt fällt die Auswahl auf Allgemein', async () => {
    const onSpeichern = vi.fn(async (_eingabe: BuchungEingabe) => {});
    const vorlage = (id: number, projektId: number): Vorlage => ({ id, name: `V${id}`, textMuster: 'Gebühr', gegenkonto: '4970', gegenkontoName: '', finanzkonto: '1200', finanzkontoName: '', richtung: 'ausgabe', steuerschluessel: 'KEIN', importRegex: null, projektId });
    render(<BuchungsMaske konten={konten} jahr={2025} vorlagen={[vorlage(7, 1), vorlage(8, 2)]} projekte={projekte} onSpeichern={onSpeichern} />);
    const wahl = screen.getByLabelText('Projekt') as HTMLSelectElement;
    fireEvent.change(screen.getByLabelText('Vorlage'), { target: { value: '7' } });
    expect(wahl.value).toBe('1');
    fireEvent.change(screen.getByLabelText('Vorlage'), { target: { value: '8' } });
    expect(wahl.value).toBe('');
    fireEvent.change(screen.getByLabelText('Betrag brutto'), { target: { value: '5,00' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Buchen' }).closest('form')!);
    await vi.waitFor(() => expect(onSpeichern).toHaveBeenCalledTimes(1));
    expect(onSpeichern.mock.calls[0]![0]).toMatchObject({ projektId: null });
  });

  it('Projekt: ohne Erfolgskonto zeigt die gesperrte Auswahl Allgemein', () => {
    render(<BuchungsMaske konten={konten} jahr={2025} projekte={projekte} onSpeichern={async () => {}} />);
    const wahl = screen.getByLabelText('Projekt') as HTMLSelectElement;
    fireEvent.change(screen.getByLabelText('Gegenkonto'), { target: { value: '4970' } });
    fireEvent.change(wahl, { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Gegenkonto'), { target: { value: '1360' } });
    expect(wahl.disabled).toBe(true);
    expect(wahl.value).toBe('');
  });
});
