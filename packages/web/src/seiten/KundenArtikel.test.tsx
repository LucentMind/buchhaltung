// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { KundenArtikel } from './KundenArtikel';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const aufrufe = (f: ReturnType<typeof stubApi>, url: string, methode: string) =>
  f.mock.calls.filter(([u, init]) => u === url && (init as RequestInit | undefined)?.method === methode).map(([, init]) => JSON.parse(String((init as RequestInit).body)));

const KUNDE = { id: 1, nummer: 'K-00001', typ: 'unternehmen', name: 'Kundenfirma GmbH', zusatz: '', ansprechpartner: '', strasse: '', hausnummer: '', plz: '', ort: '', email: 'info@kundenfirma.example', ustId: '', kaeuferreferenz: '', format: 'zugferd', zahlungszielTage: null, notiz: '', aktiv: true, standardProjektId: null };
const ARTIKEL = { id: 4, nummer: 'A-00001', name: 'Beratung', beschreibung: '', einheit: 'HUR', preisCent: 9_500, preisBrutto: false, steuersatz: 19, befreiungsgrund: '', erloeskonto: '8400', aktiv: true };

describe('Seite Kunden & Artikel', () => {
  it('legt einen Kunden an', async () => {
    const f = stubApi({ '/kunden': [], '/artikel': [] });
    render(huelle(<KundenArtikel />, { pfad: '/kunden-artikel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Neuer Kunde' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Kundenfirma GmbH' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(f.mock.calls.some(([url, init]) => url === '/api/kunden' && (init as RequestInit | undefined)?.method === 'POST')).toBe(true));
    expect(aufrufe(f, '/api/kunden', 'POST')[0]).toMatchObject({ typ: 'unternehmen', name: 'Kundenfirma GmbH', format: 'zugferd' });
  });

  it('speichert das Standardprojekt des Kunden', async () => {
    const f = stubApi({ '/kunden': [KUNDE], '/artikel': [], '/projekte': [{ id: 3, name: 'Alpha', kuerzel: 'AL', ton: 1, beschreibung: '', status: 'aktiv', startDatum: '2025-01-01', endeDatum: null }] });
    render(huelle(<KundenArtikel />, { pfad: '/kunden-artikel' }));
    fireEvent.click(await screen.findByText('Kundenfirma GmbH'));
    const wahl = (await screen.findByLabelText('Standardprojekt')) as HTMLSelectElement;
    await waitFor(() => expect(wahl.options.length).toBe(2));
    fireEvent.change(wahl, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(aufrufe(f, '/api/kunden/1', 'PUT')).toHaveLength(1));
    expect(aufrufe(f, '/api/kunden/1', 'PUT')[0]).toMatchObject({ standardProjektId: 3 });
  });

  it('ändert einen Kunden per PUT, ohne die id des Datensatzes mitzusenden', async () => {
    const f = stubApi({ '/kunden': [KUNDE], '/artikel': [] });
    render(huelle(<KundenArtikel />, { pfad: '/kunden-artikel' }));
    fireEvent.click(await screen.findByText('Kundenfirma GmbH'));
    const name = (await screen.findByLabelText('Name')) as HTMLInputElement;
    expect(name.value).toBe('Kundenfirma GmbH');
    fireEvent.change(name, { target: { value: 'Kundenfirma AG' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(aufrufe(f, '/api/kunden/1', 'PUT')).toHaveLength(1));
    const body = aufrufe(f, '/api/kunden/1', 'PUT')[0];
    expect(body).toMatchObject({ name: 'Kundenfirma AG', nummer: 'K-00001' });
    expect(body).not.toHaveProperty('id');
  });

  it('zeigt Fehler des Servers und lässt das Formular offen', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return new Response(JSON.stringify({ fehler: { code: 'KONFLIKT', nachricht: 'Kundennummer ist schon vergeben' } }), { status: 409 });
      return new Response('[]', { status: 200 });
    }));
    render(huelle(<KundenArtikel />, { pfad: '/kunden-artikel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Neuer Kunde' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Kundenfirma GmbH' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Kundennummer ist schon vergeben');
    expect(screen.getByLabelText('Name')).toBeTruthy();
  });

  it('nennt ungültige Kundendaten direkt am Feld und speichert nicht', async () => {
    const f = stubApi({ '/kunden': [], '/artikel': [] });
    render(huelle(<KundenArtikel />, { pfad: '/kunden-artikel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Neuer Kunde' }));
    fireEvent.change(screen.getByLabelText('PLZ'), { target: { value: '123' } });
    fireEvent.blur(screen.getByLabelText('PLZ'));
    expect(screen.getByText('Postleitzahl hat fünf Ziffern')).toBeTruthy();
    expect(screen.queryByText('Name fehlt')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(screen.getByText('Name fehlt')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    expect(aufrufe(f, '/api/kunden', 'POST')).toHaveLength(0);
  });

  it('lässt eine ungültige USt-IdNr. sichtbar, auch wenn der Kunde zur Privatperson wird', async () => {
    const f = stubApi({ '/kunden': [{ ...KUNDE, ustId: 'FALSCH' }], '/artikel': [] });
    render(huelle(<KundenArtikel />, { pfad: '/kunden-artikel' }));
    fireEvent.click(await screen.findByText('Kundenfirma GmbH'));
    fireEvent.change(await screen.findByLabelText('Art'), { target: { value: 'privat' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(screen.getByText('USt-IdNr. in der Form DE123456789')).toBeTruthy();
    expect(screen.getByLabelText('USt-IdNr.')).toBeTruthy();
    expect(aufrufe(f, '/api/kunden/1', 'PUT')).toHaveLength(0);
  });

  it('beginnt beim nächsten Kunden ohne alte Hinweise', async () => {
    stubApi({ '/kunden': [], '/artikel': [] });
    render(huelle(<KundenArtikel />, { pfad: '/kunden-artikel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Neuer Kunde' }));
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(screen.getByText('Name fehlt')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Neuer Kunde' }));
    expect(screen.queryByText('Name fehlt')).toBeNull();
  });

  it('nennt ein ungültiges Erlöskonto direkt am Feld', async () => {
    const f = stubApi({ '/kunden': [], '/artikel': [] });
    render(huelle(<KundenArtikel />, { pfad: '/kunden-artikel' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Artikel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Neuer Artikel' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Beratung' } });
    fireEvent.change(screen.getByLabelText('Erlöskonto'), { target: { value: '84' } });
    fireEvent.blur(screen.getByLabelText('Erlöskonto'));
    expect(screen.getByText('Kontonummer muss vierstellig sein')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(aufrufe(f, '/api/artikel', 'POST')).toHaveLength(0);
  });

  it('legt einen Artikel mit deutsch geschriebenem Preis an', async () => {
    const f = stubApi({ '/kunden': [], '/artikel': [] });
    render(huelle(<KundenArtikel />, { pfad: '/kunden-artikel' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Artikel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Neuer Artikel' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Beratung' } });
    fireEvent.change(screen.getByLabelText('Preis'), { target: { value: '1.234,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(aufrufe(f, '/api/artikel', 'POST')).toHaveLength(1));
    expect(aufrufe(f, '/api/artikel', 'POST')[0]).toMatchObject({ name: 'Beratung', preisCent: 123_450, steuersatz: 19, erloeskonto: '8400' });
  });

  it('zeigt beim Bearbeiten eines Artikels den gespeicherten Preis und fragt bei 0 % den Befreiungsgrund ab', async () => {
    stubApi({ '/kunden': [], '/artikel': [ARTIKEL] });
    render(huelle(<KundenArtikel />, { pfad: '/kunden-artikel' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Artikel' }));
    fireEvent.click(await screen.findByText('Beratung'));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText('Preis') as HTMLInputElement).value).toBe('95,00');
    expect(within(dialog).queryByLabelText('Befreiungsgrund')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Steuersatz'), { target: { value: '0' } });
    expect(within(dialog).getByLabelText('Befreiungsgrund')).toBeTruthy();
  });
});
