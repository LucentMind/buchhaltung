// @vitest-environment jsdom
import type { FreigabeAntwort } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FreigabeKarte } from './FreigabeKarte';
import type { VerlaufEintrag } from './verlaufHelfer';

afterEach(cleanup);
type F = Extract<VerlaufEintrag, { typ: 'freigabe' }>;
const vorschau = {
  datum: '2026-03-12', belegnummer: '2026-03-002', text: 'Adobe', sollCent: 7139, habenCent: 7139,
  zeilen: [
    { konto: '4964', kontoName: 'Software-Abos', seite: 'soll' as const, betragCent: 5999, steuerschluessel: 'RC19_EU' as const, erzeugtDurchSteuer: false },
    { konto: '1577', kontoName: 'Vorsteuer 13b', seite: 'soll' as const, betragCent: 1140, steuerschluessel: null, erzeugtDurchSteuer: true },
    { konto: '1787', kontoName: 'USt 13b', seite: 'haben' as const, betragCent: 1140, steuerschluessel: null, erzeugtDurchSteuer: true },
    { konto: '1200', kontoName: 'Bank', seite: 'haben' as const, betragCent: 5999, steuerschluessel: null, erzeugtDurchSteuer: false },
  ],
};
const eingabeEinfach = { eingabe: { art: 'einfach', datum: '2026-03-12', text: 'Adobe', richtung: 'ausgabe', bruttoCent: 5999, finanzkonto: '1200', gegenkonto: '4964', steuerschluessel: 'RC19_EU', vorlageId: null } };
const buchung: F = { typ: 'freigabe', anfrageId: 'a1', tool: 'buchung_erstellen', stufe: 'buchung', eingabe: eingabeEinfach, vorschau, ergebnis: null };
const render2 = (e: F) => { const antworten: FreigabeAntwort[] = []; render(<MemoryRouter><FreigabeKarte eintrag={e} onAntwort={(a) => { antworten.push(a); }} /></MemoryRouter>); return antworten; };

describe('FreigabeKarte', () => {
  it('Buchungskarte zeigt Vorschau und gibt unverändert frei', () => {
    const antworten = render2(buchung);
    expect(screen.getByText('Buchung anlegen')).toBeTruthy();
    expect(screen.getByText('2026-03-002')).toBeTruthy();
    expect(screen.getAllByText('Software-Abos')).toHaveLength(1);
    expect(screen.getByText('71,39 €', { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Freigeben' }));
    expect(antworten).toEqual([{ entscheidung: 'freigeben' }]);
  });

  it('Bearbeiten ändert Betrag und Text und sendet die geänderte Eingabe', () => {
    const antworten = render2(buchung);
    fireEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }));
    fireEvent.change(screen.getByLabelText('Betrag brutto (€)'), { target: { value: '49,99' } });
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Adobe März' } });
    fireEvent.click(screen.getByRole('button', { name: 'Geändert freigeben' }));
    expect(antworten[0]).toEqual({ entscheidung: 'freigeben', eingabe: { eingabe: { ...eingabeEinfach.eingabe, bruttoCent: 4999, text: 'Adobe März' } } });
  });

  it('Ablehnen mit Kommentar', () => {
    const antworten = render2(buchung);
    fireEvent.click(screen.getByRole('button', { name: 'Ablehnen' }));
    fireEvent.change(screen.getByPlaceholderText(/Grund/), { target: { value: 'falsches Konto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ablehnung senden' }));
    expect(antworten).toEqual([{ entscheidung: 'ablehnen', kommentar: 'falsches Konto' }]);
  });

  it('kritische Karte braucht das Häkchen', () => {
    const antworten = render2({ typ: 'freigabe', anfrageId: 'a2', tool: 'buchung_loeschen', stufe: 'kritisch', eingabe: { id: 7 }, vorschau: null, ergebnis: null });
    expect(screen.getByText(/endgültig gelöscht/)).toBeTruthy();
    const knopf = screen.getByRole('button', { name: 'Freigeben' }) as HTMLButtonElement;
    expect(knopf.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Folgen verstanden/));
    expect(knopf.disabled).toBe(false);
    fireEvent.click(knopf);
    expect(antworten).toEqual([{ entscheidung: 'freigeben' }]);
  });

  it('normale Karte zeigt Felder mit deutschen Bezeichnungen; erledigte Karte zeigt nur das Ergebnis', () => {
    render2({ typ: 'freigabe', anfrageId: 'a3', tool: 'konto_anlegen', stufe: 'normal', eingabe: { eingabe: { nummer: '4964', name: 'Software-Abos', typ: 'aufwand', aktiv: true } }, vorschau: null, ergebnis: null });
    expect(screen.getByText('Konto anlegen')).toBeTruthy();
    expect(screen.getByText('Nummer')).toBeTruthy();
    expect(screen.getByText('4964')).toBeTruthy();
    cleanup();
    render2({ ...buchung, ergebnis: 'bearbeitet' });
    expect(screen.getByText('bearbeitet und freigegeben')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Freigeben' })).toBeNull();
  });

  it('Bearbeiten gibt es nur bei Stufe buchung; Ablehnen geht auch bei kritisch ohne Häkchen', () => {
    const antworten = render2({ typ: 'freigabe', anfrageId: 'a2', tool: 'buchung_loeschen', stufe: 'kritisch', eingabe: { id: 7 }, vorschau: null, ergebnis: null });
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ablehnen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ablehnung senden' }));
    expect(antworten).toEqual([{ entscheidung: 'ablehnen' }]);
    cleanup();
    render2({ typ: 'freigabe', anfrageId: 'a3', tool: 'konto_anlegen', stufe: 'normal', eingabe: { eingabe: { nummer: '4964' } }, vorschau: null, ergebnis: null });
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
  });

  describe('Bearbeiten mit Summenprüfung', () => {
    const zeilen = [
      { konto: '4964', seite: 'soll', betragCent: 5999 },
      { konto: '1200', seite: 'haben', betragCent: 5999 },
    ];
    const manuell: F = { ...buchung, anfrageId: 'm1', eingabe: { eingabe: { art: 'manuell', datum: '2026-03-12', text: 'Adobe', zeilen } } };
    const bearbeiten = (e: F, zeilenText?: unknown) => {
      const antworten = render2(e);
      fireEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }));
      if (zeilenText !== undefined) fireEvent.change(screen.getByLabelText('Zeilen (JSON)'), { target: { value: JSON.stringify(zeilenText) } });
      fireEvent.click(screen.getByRole('button', { name: 'Geändert freigeben' }));
      return antworten;
    };

    it('blockiert ungleiche Summen und nennt beide Summen', () => {
      const antworten = bearbeiten(manuell, [zeilen[0], { ...zeilen[1], betragCent: 5000 }]);
      expect(antworten).toEqual([]);
      const alarm = screen.getByRole('alert').textContent!;
      expect(alarm).toContain('59,99');
      expect(alarm).toContain('50,00');
    });

    it('blockiert ungültige Beträge, Konten, Seiten und zu wenige Zeilen', () => {
      for (const schlecht of [
        [zeilen[0], { ...zeilen[1], betragCent: 0 }],
        [zeilen[0], { ...zeilen[1], betragCent: 59.99 }],
        [zeilen[0], { ...zeilen[1], konto: '12' }],
        [zeilen[0], { ...zeilen[1], seite: 'links' }],
        [zeilen[0]],
      ]) {
        cleanup();
        expect(bearbeiten(manuell, schlecht)).toEqual([]);
        expect(screen.getByRole('alert')).toBeTruthy();
      }
    });

    it('lässt eine ausgeglichene Buchung durch', () => {
      const neu = [{ konto: '4964', seite: 'soll', betragCent: 4999 }, { konto: '1200', seite: 'haben', betragCent: 4999 }];
      const antworten = bearbeiten(manuell, neu);
      expect(antworten).toEqual([{ entscheidung: 'freigeben', eingabe: { eingabe: { art: 'manuell', datum: '2026-03-12', text: 'Adobe', zeilen: neu } } }]);
    });

    it('einfache Buchung: Betrag 0 und ungültiges Datum werden blockiert', () => {
      let antworten = render2(buchung);
      fireEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }));
      fireEvent.change(screen.getByLabelText('Betrag brutto (€)'), { target: { value: '0' } });
      fireEvent.click(screen.getByRole('button', { name: 'Geändert freigeben' }));
      expect(antworten).toEqual([]);
      expect(screen.getByText('Betrag muss größer als null sein')).toBeTruthy();
      cleanup();
      antworten = render2(buchung);
      fireEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }));
      fireEvent.change(screen.getByLabelText('Datum'), { target: { value: '2026-02-30' } });
      fireEvent.click(screen.getByRole('button', { name: 'Geändert freigeben' }));
      expect(antworten).toEqual([]);
      expect(screen.getByText(/Das Datum muss ein gültiges Datum/)).toBeTruthy();
    });
  });

  it('sperrt die Knöpfe, solange die Antwort unterwegs ist', async () => {
    let fertig!: () => void;
    const onAntwort = vi.fn(() => new Promise<void>((r) => { fertig = r; }));
    render(<MemoryRouter><FreigabeKarte eintrag={buchung} onAntwort={onAntwort} /></MemoryRouter>);
    const knopf = screen.getByRole('button', { name: 'Freigeben' }) as HTMLButtonElement;
    fireEvent.click(knopf);
    await waitFor(() => expect(knopf.disabled).toBe(true));
    fireEvent.click(knopf);
    expect(onAntwort).toHaveBeenCalledTimes(1);
    expect((screen.getByRole('button', { name: 'Ablehnen' }) as HTMLButtonElement).disabled).toBe(true);
    fertig();
    await waitFor(() => expect(knopf.disabled).toBe(false));
  });

  it('warnt bei einer Buchung in einem abgeschlossenen Jahr und zeigt das Datum deutsch', () => {
    render(<MemoryRouter><FreigabeKarte eintrag={buchung} gesperrt onAntwort={() => undefined} /></MemoryRouter>);
    expect(screen.getByText(/Geschäftsjahr 2026 ist abgeschlossen/)).toBeTruthy();
    expect(screen.getByText('12.03.2026')).toBeTruthy();
    cleanup();
    render(<MemoryRouter><FreigabeKarte eintrag={{ ...buchung, ergebnis: 'freigegeben' }} gesperrt onAntwort={() => undefined} /></MemoryRouter>);
    expect(screen.queryByText(/ist abgeschlossen/)).toBeNull();
  });

  it('weist nach „bearbeitet“ darauf hin, dass die Vorschau den ursprünglichen Vorschlag zeigt', () => {
    render2({ ...buchung, ergebnis: 'bearbeitet' });
    expect(screen.getByText(/ursprünglichen Vorschlag/)).toBeTruthy();
    cleanup();
    render2({ ...buchung, ergebnis: 'freigegeben' });
    expect(screen.queryByText(/ursprünglichen Vorschlag/)).toBeNull();
  });

  it('nennt beim Anhängen den Dateinamen statt der Anhang-ID', () => {
    const eintrag: F = { typ: 'freigabe', anfrageId: 'a9', tool: 'beleg_anhaengen', stufe: 'normal', eingabe: { buchungId: 186, anhangId: 1 }, vorschau: null, ergebnis: null };
    render(<MemoryRouter><FreigabeKarte eintrag={eintrag} anhangName={(id) => (id === 1 ? 'Adobe-Rechnung.pdf' : undefined)} onAntwort={() => undefined} /></MemoryRouter>);
    expect(screen.getByText('Datei')).toBeTruthy();
    expect(screen.getByText('Adobe-Rechnung.pdf')).toBeTruthy();
  });
});
