// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { huelle, stubApi } from '../test/attrappen';
import { KundenArtikel } from './KundenArtikel';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const aufrufe = (f: ReturnType<typeof stubApi>, url: string, methode: string) =>
  f.mock.calls.filter(([u, init]) => u === url && (init as RequestInit | undefined)?.method === methode).map(([, init]) => JSON.parse(String((init as RequestInit).body)));

const KUNDE = { id: 1, nummer: 'K-00001', typ: 'unternehmen', name: 'Kundenfirma GmbH', zusatz: '', ansprechpartner: '', strasse: '', hausnummer: '', plz: '', ort: '', email: 'info@kundenfirma.example', ustId: '', kaeuferreferenz: '', format: 'zugferd', zahlungszielTage: null, notiz: '', aktiv: true };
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
      if (init?.method === 'POST') return new Response(JSON.stringify({ fehler: { code: 'VALIDIERUNG', nachricht: 'Name fehlt' } }), { status: 400 });
      return new Response('[]', { status: 200 });
    }));
    render(huelle(<KundenArtikel />, { pfad: '/kunden-artikel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Neuer Kunde' }));
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Name fehlt');
    expect(screen.getByLabelText('Name')).toBeTruthy();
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
