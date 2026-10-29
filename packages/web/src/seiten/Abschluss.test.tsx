// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { Abschluss } from './Abschluss';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const zeile = (konto: string, seite: 'soll' | 'haben', betragCent: number) => ({ konto, seite, betragCent, steuerschluessel: null, erzeugtDurchSteuer: false });
const steuern = {
  jahr: 2026, einstellungen: { hebesatzProzent: 490, verlustvortragKstCent: 735_900, verlustvortragGewstCent: 735_900, verlustvortragStandJahr: 2023 },
  vortragKstVorCent: 796_942, vortragGewstVorCent: 796_942, ergebnisCent: 28_621, nichtAbziehbarCent: 0, hinweise: [], kette: [],
  gueltig: true,
  vorauszahlungen: { kstCent: 0, solzCent: 0, gewstCent: 0 }, rueckstellung: { kstCent: 0, solzCent: 0, gewstCent: 0 }, erstattung: { kstCent: 0, solzCent: 0, gewstCent: 0 }, ueberschrieben: null,
  steuern: { steuerlichesErgebnisCent: 28_621, summeCent: 0, kst: { verlustabzugCent: 28_621, zvECent: 0, steuerCent: 0, solzCent: 0, verlustvortragNeuCent: 768_321 }, gewst: { verlustabzugCent: 28_621, gewerbeertragCent: 0, messbetragCent: 0, steuerCent: 0, verlustvortragNeuCent: 768_321 } },
};
const status = {
  jahr: 2026, status: 'offen', abschliessbar: false, gruende: ['Prüfungen enthalten Fehler'],
  schritte: [
    { schritt: 'afa', status: 'entfaellt', buchungen: [], soll: [], hinweis: null },
    { schritt: 'ust', status: 'offen', buchungen: [], soll: [{ datum: '2026-12-31', text: 'Umsatzsteuer-Verrechnung 2026', zeilen: [zeile('1776', 'soll', 48_120), zeile('1790', 'haben', 48_120)] }], hinweis: null },
    { schritt: 'rueckstellung', status: 'entfaellt', buchungen: [], soll: [], hinweis: 'Kein positives zu versteuerndes Einkommen' },
    { schritt: 'ergebnis', status: 'offen', buchungen: [], soll: [], hinweis: null },
    { schritt: 'verwendung', status: 'offen', buchungen: [], soll: [], hinweis: null },
  ],
  pruefungen: [
    { code: 'SCHRITT_OFFEN', grad: 'fehler', bereich: 'abschluss', text: 'Abschlussschritt „Umsatzsteuer-Verrechnung“ ist noch nicht erzeugt' },
    { code: 'BELEG_FEHLT', grad: 'hinweis', bereich: 'laufend', text: 'Buchung 2026-07-002 „Beispiel Software GmbH“ über 2.380,00 € hat keinen Beleg', buchungId: 7 },
  ],
  steuern, bilanz: { differenzCent: 0 }, guv: {},
};

const stubs = (st: unknown = status) => stubApi({
  '/geschaeftsjahre/2026/abschluss': st,
  '/einstellungen': steuern.einstellungen,
  '/migration/ergebnisuebernahme': [],
  '/konten': [{ id: 1, nummer: '1776', name: 'Umsatzsteuer 19 %', typ: 'steuer', taxonomiePosition: null, aktiv: true }],
  '/geschaeftsjahre': [],
});

describe('Abschluss', () => {
  it('führt durch die Schritte und gruppiert die Prüfungen', async () => {
    const f = stubs();
    render(huelle(<Abschluss />, { jahr: 2026, pfad: '/abschluss' }));
    const jetzt = await screen.findByText('3 USt-Verrechnung');
    expect(jetzt.closest('li')!.getAttribute('aria-current')).toBe('step');
    expect(screen.getByText('Umsatzsteuer 19 %')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Schritt 3' }).getAttribute('href')).toBe('#schritt-ust');
    expect(screen.getByRole('link', { name: 'Buchung öffnen' }).getAttribute('href')).toBe('/buchen?beleg=7');
    expect(screen.getByRole('img', { name: /Verlustvortrag KSt: verbleibt 7\.683,21, genutzt 286,21/ })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Jahr 2026 abschließen' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Umsatzsteuer-Verrechnung erzeugen' }));
    await waitFor(() => expect((f.mock.calls as unknown[][]).some(([url, init]) => url === '/api/geschaeftsjahre/2026/abschluss/ust' && (init as RequestInit | undefined)?.method === 'POST')).toBe(true));
  });

  it('zeigt Vorauszahlungen mit Rückstellung oder Erstattung im Rechenweg', async () => {
    stubs({ ...status, steuern: { ...steuern, vorauszahlungen: { kstCent: 1_000_000, solzCent: 0, gewstCent: 0 }, rueckstellung: { kstCent: 0, solzCent: 82_500, gewstCent: 0 }, erstattung: { kstCent: 500_000, solzCent: 0, gewstCent: 0 } } });
    render(huelle(<Abschluss />, { jahr: 2026, pfad: '/abschluss' }));
    expect(await screen.findByText('Körperschaftsteuer: Vorauszahlungen 10.000,00')).toBeTruthy();
    expect(screen.getByText('Erstattung 5.000,00')).toBeTruthy();
    expect(screen.getByText('Rückstellung 825,00')).toBeTruthy();
    expect(screen.queryByText(/Überschriebene Jahressteuern/)).toBeNull();
  });

  it('zeigt überschriebene Jahressteuern im Rechenweg', async () => {
    stubs({ ...status, steuern: { ...steuern, ueberschrieben: { kstCent: 45_000, solzCent: 2475, gewstCent: 37_800 } } });
    render(huelle(<Abschluss />, { jahr: 2026, pfad: '/abschluss' }));
    expect(await screen.findByText('Überschriebene Jahressteuern (z. B. Bescheid)')).toBeTruthy();
    expect(screen.getByText('KSt 450,00 · SolZ 24,75 · GewSt 378,00')).toBeTruthy();
  });

  it('zeigt bis zum Standjahr nur den Hinweis und kein Überschreiben-Formular', async () => {
    const hinweis = 'Das Jahr liegt nicht nach dem Standjahr des Verlustvortrags; Steuerparameter prüfen. Keine Rückstellung berechnet';
    stubs({ ...status, steuern: { ...steuern, gueltig: false, hinweise: [hinweis] } });
    render(huelle(<Abschluss />, { jahr: 2026, pfad: '/abschluss' }));
    expect(await screen.findByText('Keine Steuerberechnung für 2026.')).toBeTruthy();
    expect(screen.queryByLabelText('KSt')).toBeNull();
  });
});
