// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAgent } from '../kontext/AgentKontext';
import { huelle, stubApi } from '../test/attrappen';
import { Konten } from './Konten';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const zeile = (konto: string, name: string, typ: string, ebCent: number, sollCent: number, habenCent: number) => ({ konto, name, typ, ebCent, sollCent, habenCent, saldoCent: ebCent + sollCent - habenCent });

function stubs() {
  stubApi({
    '/auswertungen/saldenliste': [zeile('1200', 'Bank', 'aktiv', 402_150, 305_210, 228_145), zeile('0800', 'Gezeichnetes Kapital', 'passiv', -2_500_000, 0, 0), zeile('4806', 'Wartungskosten', 'aufwand', 0, 141_235, 0)],
    '/auswertungen/kontenblatt': { konto: '1200', name: 'Bank', typ: 'aktiv', ebCent: 402_150, schlussCent: 479_215, zeilen: [{ buchungId: 9, datum: '2026-10-14', belegnummer: '2026-10-001', text: 'Muster Software', sollCent: 0, habenCent: 1_827, laufendCent: 479_215 }] },
    '/kontoauszug-saldo': [{ id: 1, konto: '1200', datum: '2026-10-14', saldoCent: 479_215 }],
    '/konten': [],
    '/geschaeftsjahre': [],
  });
}

describe('Konten', () => {
  it('zeigt Salden mit S/H in Gruppen und öffnet das Kontenblatt', async () => {
    stubs();
    render(huelle(<Konten />, { jahr: 2026, pfad: '/konten' }));
    const kapital = (await screen.findByRole('button', { name: '0800 Gezeichnetes Kapital' })).closest('tr')!;
    expect(within(kapital).getAllByText('25.000,00 H')).toHaveLength(2);
    expect(screen.getByText('Aktivkonten')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bilanzkonten' }));
    expect(screen.queryByRole('button', { name: '4806 Wartungskosten' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '1200 Bank' }));
    const blatt = await screen.findByRole('region', { name: 'Kontenblatt 1200 Bank' });
    // Das Kontenblatt klappt als Zeile direkt unter dem Konto auf.
    expect(blatt.closest('tr')?.previousElementSibling?.textContent).toContain('1200 Bank');
    expect(screen.getByRole('button', { name: '1200 Bank' }).getAttribute('aria-expanded')).toBe('true');
    expect(within(blatt).getByText(/stimmt mit dem Buchsaldo überein/)).toBeTruthy();
    expect(within(blatt).getByRole('link', { name: 'Muster Software' }).getAttribute('href')).toBe('/buchen?beleg=9');
    // Erneuter Klick auf das Konto klappt es wieder zu.
    fireEvent.click(screen.getByRole('button', { name: '1200 Bank' }));
    expect(screen.queryByRole('region', { name: 'Kontenblatt 1200 Bank' })).toBeNull();
  });

  it('öffnet über ?ansicht=plan den Kontenplan', async () => {
    stubs();
    render(huelle(<Konten />, { jahr: 2026, pfad: '/konten?ansicht=plan' }));
    expect(screen.getByRole('tab', { name: /Kontenplan/ }).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByLabelText('Konten suchen')).toBeTruthy();
  });

  it('meldet einen Fehler beim Ändern der Kategorie', async () => {
    const f = stubApi({
      '/konten': [{ id: 2, nummer: '4806', name: 'Wartungskosten', typ: 'aufwand', taxonomiePosition: null, aktiv: true }],
      '/konten/kategorien': [{ konto: '4806', name: 'Wartungskosten', typ: 'aufwand', standard: 'software', kategorie: 'software', ueberschrieben: false }],
      '/auswertungen/saldenliste': [], '/kontoauszug-saldo': [], '/geschaeftsjahre': [],
    });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (init?.method === 'PUT'
      ? new Response(JSON.stringify({ fehler: { code: 'UNGUELTIG', nachricht: 'Kategorie abgelehnt' } }), { status: 400 })
      : f(url, init))));
    render(huelle(<Konten />, { jahr: 2026, pfad: '/konten?ansicht=plan' }));
    fireEvent.change(await screen.findByLabelText('Kategorie 4806'), { target: { value: 'buero' } });
    expect(await screen.findByText('Kategorie abgelehnt')).toBeTruthy();
  });
});

function Sonde() {
  const { auswahl } = useAgent();
  return <output data-testid="auswahl">{JSON.stringify(auswahl)}</output>;
}

describe('Konten: Auswahl für den Assistenten', () => {
  it('meldet das Konto aus ?konto= als Auswahl', async () => {
    stubs();
    render(huelle(<><Sonde /><Konten /></>, { pfad: '/konten?konto=1200' }));
    await screen.findByRole('region', { name: 'Kontenblatt 1200 Bank' });
    expect(screen.getByTestId('auswahl').textContent).toBe('{"konto":"1200"}');
  });
  it('meldet ohne Parameter keine Auswahl', async () => {
    stubs();
    render(huelle(<><Sonde /><Konten /></>, { pfad: '/konten' }));
    await screen.findByRole('button', { name: '1200 Bank' });
    expect(screen.getByTestId('auswahl').textContent).toBe('null');
  });
});
