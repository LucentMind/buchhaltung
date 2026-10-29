// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { Einstellungen } from './Einstellungen';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Einstellungen', () => {
  it('wechselt über die Unternavigation und zeigt den Import als Gefahrenbereich', async () => {
    stubApi({ '/stammdaten': null, '/einstellungen': null, '/geschaeftsjahre': [], '/konten': [], '/vorlagen': [], '/migration/anpassungsvorschlag': null });
    render(huelle(<Einstellungen />, { pfad: '/einstellungen?bereich=import' }));
    expect(screen.getByRole('link', { name: 'Import und Migration' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('heading', { name: 'Excel-Archiv importieren' })).toBeTruthy();
    const ersetzen = screen.getByLabelText(/vorhandene Daten ersetzen/) as HTMLInputElement;
    fireEvent.click(ersetzen);
    expect(ersetzen.checked).toBe(true);
    expect(screen.getByRole('button', { name: 'Ersetzen und importieren …' })).toBeTruthy();
    expect(screen.queryByText(/Klärungsliste/)).toBeNull();
  });

  it('zeigt ohne Parameter den Bereich Firma und Steuern', () => {
    stubApi({ '/stammdaten': null, '/einstellungen': null, '/geschaeftsjahre': [], '/konten': [], '/vorlagen': [], '/migration/anpassungsvorschlag': null });
    render(huelle(<Einstellungen />, { pfad: '/einstellungen' }));
    expect(screen.getByRole('link', { name: 'Firma und Steuern' }).getAttribute('aria-current')).toBe('page');
  });

  it('bietet den Bereich Datensicherung an', async () => {
    stubApi({ '/stammdaten': null, '/einstellungen': null, '/geschaeftsjahre': [], '/konten': [], '/vorlagen': [], '/migration/anpassungsvorschlag': null, '/sicherung/status': { zielordner: null, zielErreichbar: false, letzteSicherung: null, letzterFehler: null, letzteAenderung: null, laeuft: false, wartung: false, pruefung: null, wiederherstellungen: [] } });
    render(huelle(<Einstellungen />, { pfad: '/einstellungen?bereich=sicherung' }));
    expect(screen.getByRole('link', { name: 'Datensicherung' }).getAttribute('aria-current')).toBe('page');
    expect(await screen.findByRole('heading', { name: 'Zielordner' })).toBeTruthy();
  });

  it('bietet den Bereich Belegeingang an', async () => {
    stubApi({ '/stammdaten': null, '/einstellungen': null, '/geschaeftsjahre': [], '/konten': [], '/vorlagen': [], '/migration/anpassungsvorschlag': null, '/belegeingang/einstellungen': { modus: 'manuell', deckelUsd: 2, modell: 'claude-sonnet-5-5' }, '/belegeingang': { modus: 'manuell', deckelUsd: 2, modell: 'claude-sonnet-5-5', kostenMonatUsd: 0, anmeldungFehlt: false, eintraege: [] } });
    render(huelle(<Einstellungen />, { pfad: '/einstellungen?bereich=belegeingang' }));
    expect(screen.getByRole('link', { name: 'Belegeingang' }).getAttribute('aria-current')).toBe('page');
    expect(await screen.findByLabelText('Monatsdeckel (USD)')).toBeTruthy();
  });

  it('bietet den Bereich Rechnungen an', async () => {
    stubApi({ '/stammdaten': null, '/einstellungen': null, '/geschaeftsjahre': [], '/konten': [], '/vorlagen': [], '/migration/anpassungsvorschlag': null, '/rechnung-einstellungen': { iban: '', bic: '', bank: '', kontaktName: '', email: '', telefon: '', website: '', zahlungszielTage: 14, bagatellCent: 500, mahnfristTage: 10, formatRechnung: 'R-{N:5}', formatKunde: 'K-{N:5}', textZahlung: '', textFussUnternehmen: '', textFussPrivat: '', textMahnung1: '', textMahnung2: '', textMahnung3: '', logo: false, letzteRechnung: 0, letzteKunde: 0 } });
    render(huelle(<Einstellungen />, { pfad: '/einstellungen?bereich=rechnungen' }));
    expect(screen.getByRole('link', { name: 'Rechnungen' }).getAttribute('aria-current')).toBe('page');
    expect(await screen.findByLabelText('IBAN')).toBeTruthy();
  });
});
