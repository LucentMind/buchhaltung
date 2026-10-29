// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JahrProvider, useJahr } from '../kontext/JahrKontext';
import { Voranmeldung } from './Voranmeldung';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const uebersicht = (extra: object = {}) => ({
  jahr: 2026, einstellung: { zeitraum: 'quartal', dauerfrist: false, svzCent: null }, vorgabe: { zeitraum: 'quartal', dauerfrist: false, svzCent: null },
  vorschlag: { art: 'quartal', begruendung: 'Vorjahressteuer 3.000,00 € bis 9.000,00 €: vierteljährlich.' }, vorjahresSteuerCent: 300_000, svzVorschlagCent: null, warnungen: [],
  zeitraeume: [
    { zeitraum: '41', name: '1. Quartal', von: '2026-01-01', bis: '2026-03-31', faelligAm: '2026-04-10', status: 'abweichend', kz83Cent: 3_800, uebermitteltAm: '2026-04-09', version: 1 },
    { zeitraum: '42', name: '2. Quartal', von: '2026-04-01', bis: '2026-06-30', faelligAm: '2026-07-10', status: 'laufend', kz83Cent: 0, uebermitteltAm: null, version: null },
  ],
  abgleich: { fehlend: ['42'], kennzahlen: [], vorauszahlungssollCent: 1_900, vorauszahlungssollQuelle: 'konten', gezahltCent: 1_900, offenCent: 0, altbestand1790Cent: 0 },
  ...extra,
});
const detail = {
  status: 'abweichend', faelligAm: '2026-04-10',
  abgaben: [{ jahr: 2026, zeitraum: '41', version: 1, uebermitteltAm: '2026-04-09', kennzahlen: { '81': 10_000, '83': 1_900 }, kz83Cent: 1_900, notiz: '', erstelltAm: 'x' }],
  abweichungen: [{ kennzahl: '81', bezeichnung: 'Steuerpflichtige Umsätze 19 %', uebermitteltCent: 10_000, aktuellCent: 20_000 }],
  hilfe: {
    art: 'ustva', jahr: 2026, zeitraum: '41', tabellenJahr: 2025, einstieg: 'Mein ELSTER › Umsatzsteuer-Voranmeldung 2026', warnungen: [], hinweis: 'Keine Beratung.', kennzahlen: { '81': 20_000, '83': 3_800 }, kz83Cent: 3_800,
    felder: [{ schluessel: 'ustva.umsatz19', formular: 'Umsatzsteuer-Voranmeldung', seite: 'Lieferungen und sonstige Leistungen', zeile: null, kennzahl: '81', bezeichnung: 'Steuerpflichtige Umsätze 19 %', format: 'euro', aktion: 'eintragen', geprueft: false, wertCent: 20_000, copy: '200', herleitung: 'Netto-Zeilen' }],
  },
};

const abgabe = { jahr: 2026, zeitraum: '41', version: 2, uebermitteltAm: '2026-04-09', kennzahlen: { '81': 20_000, '83': 3_800 }, kz83Cent: 3_800, notiz: '', erstelltAm: 'x' };

function JahrWahl() {
  const { jahr, setJahr } = useJahr();
  return <button type="button" onClick={() => setJahr(2025)}>Jahr {jahr}</button>;
}

function zeige(antworten: Record<string, unknown>, start = '/voranmeldung') {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const pfad = url.replace(/^.*\/api/, '');
    if (init?.method === 'POST') return new Response(JSON.stringify(abgabe), { status: 201 });
    if (init?.method && init.method !== 'GET') return new Response(null, { status: 204 });
    return new Response(JSON.stringify(antworten[pfad] ?? []), { status: 200 });
  });
  vi.stubGlobal('fetch', fetch);
  localStorage.setItem('buchhaltung.jahr', '2026');
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[start]}><JahrProvider><JahrWahl /><Voranmeldung /></JahrProvider></MemoryRouter>
    </QueryClientProvider>,
  );
  return fetch;
}

describe('Voranmeldung', () => {
  it('zeigt Zeiträume mit Status, den gewählten Zeitraum mit Kennzahl und Abweichung', async () => {
    zeige({ '/ustva/2026': uebersicht(), '/ustva/2026/41': detail });
    expect(await screen.findByRole('button', { name: '1. Quartal' })).toBeTruthy();
    expect(screen.getAllByText('abweichend').length).toBeGreaterThan(0);
    expect(screen.getByText('läuft')).toBeTruthy();
    expect(await screen.findByText('Mein ELSTER › Umsatzsteuer-Voranmeldung 2026')).toBeTruthy();
    expect(screen.getByRole('button', { name: '200 ⧉' })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Abweichungen' }).textContent).toContain('100,00 €');
    expect(screen.getByRole('button', { name: 'Berichtigung übermittelt' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Zahlung buchen' }).getAttribute('href')).toContain('gegenkonto=');
  });

  it('Zahlung buchen nach Übermittlung: Betrag der übermittelten Version, nicht der aktuelle Kz 83', async () => {
    zeige({ '/ustva/2026': uebersicht(), '/ustva/2026/41': detail });
    const href = (await screen.findByRole('link', { name: 'Zahlung buchen' })).getAttribute('href')!;
    const p = new URLSearchParams(href.split('?')[1]);
    expect(p.get('betrag')).toBe('19,00');
    expect(p.get('text')).toBe('USt-Vorauszahlung Q1/2026');
  });

  it('Zahlung buchen nach Berichtigung: Differenz als USt-Berichtigung, ohne Differenz kein Knopf', async () => {
    const v2 = { ...detail.abgaben[0], version: 2, kennzahlen: { '81': 20_000, '83': 3_800 }, kz83Cent: 3_800 };
    zeige({ '/ustva/2026': uebersicht(), '/ustva/2026/41': { ...detail, status: 'uebermittelt', abgaben: [detail.abgaben[0], v2], abweichungen: [] } });
    const p = new URLSearchParams((await screen.findByRole('link', { name: 'Zahlung buchen' })).getAttribute('href')!.split('?')[1]);
    expect(p.get('betrag')).toBe('19,00');
    expect(p.get('text')).toBe('USt-Berichtigung Q1/2026');
    cleanup();
    zeige({ '/ustva/2026': uebersicht(), '/ustva/2026/41': { ...detail, status: 'uebermittelt', abgaben: [{ ...detail.abgaben[0], kz83Cent: 3_800 }, v2], abweichungen: [] } });
    await screen.findByText('Mein ELSTER › Umsatzsteuer-Voranmeldung 2026');
    expect(screen.queryByRole('link', { name: 'Zahlung buchen' })).toBeNull();
  });

  it('nicht eingerichtet: Einstellung mit Vorgabe speichern', async () => {
    const fetch = zeige({ '/ustva/2026': uebersicht({ einstellung: null, zeitraeume: [], abgleich: null }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(fetch.mock.calls.some(([url, init]) => String(url).endsWith('/ustva/2026/einstellung') && init?.method === 'PUT')).toBe(true));
    const [, init] = fetch.mock.calls.find(([url]) => String(url).endsWith('/ustva/2026/einstellung'))!;
    expect(JSON.parse(String(init?.body))).toEqual({ zeitraum: 'quartal', dauerfrist: false, svzCent: null });
  });

  it('Übermittlung mit Datum festhalten', async () => {
    const fetch = zeige({ '/ustva/2026': uebersicht(), '/ustva/2026/41': { ...detail, status: 'ueberfaellig', abgaben: [], abweichungen: [] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Als übermittelt markieren' }));
    fireEvent.change(screen.getByLabelText('Übermittelt am'), { target: { value: '2026-04-09' } });
    fireEvent.click(screen.getByRole('button', { name: 'Festhalten' }));
    await waitFor(() => expect(fetch.mock.calls.some(([url, init]) => String(url).endsWith('/ustva/2026/41/abgaben') && init?.method === 'POST' && JSON.parse(String(init.body)).uebermitteltAm === '2026-04-09')).toBe(true));
    // Erfolg: Formular schließt und die Daten werden neu geladen.
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Übermittlung festhalten' })).toBeNull());
    await waitFor(() => expect(fetch.mock.calls.filter(([url, init]) => String(url).endsWith('/ustva/2026/41') && !init?.method).length).toBeGreaterThan(1));
    expect(screen.queryByText(/Antwort ist kein JSON/)).toBeNull();
  });

  it('Markierung zurücknehmen nach Bestätigung', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    const fetch = zeige({ '/ustva/2026': uebersicht(), '/ustva/2026/41': detail });
    fireEvent.click(await screen.findByRole('button', { name: 'Markierung zurücknehmen' }));
    expect(window.confirm).toHaveBeenCalledOnce();
    await waitFor(() => expect(fetch.mock.calls.some(([url, init]) => String(url).endsWith('/ustva/2026/41/abgaben/letzte') && init?.method === 'DELETE')).toBe(true));
  });

  it('nimmt ?jahr= einmal als globales Jahr, danach bleibt die Jahreswahl frei', async () => {
    zeige({ '/ustva/2026': uebersicht(), '/ustva/2026/42': { ...detail, status: 'laufend', abgaben: [], abweichungen: [] }, '/ustva/2025': uebersicht({ jahr: 2025, zeitraeume: [] }) }, '/voranmeldung?jahr=2026&zeitraum=42');
    expect(await screen.findByRole('button', { name: 'Jahr 2026' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Jahr 2026' }));
    expect(await screen.findByRole('button', { name: 'Jahr 2025' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Jahr 2025' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: /USt-Voranmeldung 2025/ })).toBeTruthy();
  });
});
