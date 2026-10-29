// @vitest-environment jsdom
import type { BelegEingang, BelegeingangListe } from '@buchhaltung/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErfassungKontext } from '../kontext/ErfassungKontext';
import { huelle } from '../test/attrappen';
import { Belegeingang } from './Belegeingang';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const eintrag = (x: Partial<BelegEingang>): BelegEingang => ({
  id: 1, sha256: 'a'.repeat(64), dateiname: 'rechnung.pdf', mime: 'application/pdf', groesseBytes: 1000, quelle: 'ablage', status: 'erkannt', hinweis: null, datum: '2025-03-03', betragCent: 11_900, steuerCent: null,
  aussteller: 'Muster Software GmbH', rechnungsnummer: 'R-2025-0042', erkanntDurch: 'text', kostenUsd: 0, erstelltAm: '2026-10-29T10:00:00.000Z', stufe: 'sicher', moeglichDoppeltMit: null,
  kandidaten: [{ buchungId: 7, belegnummer: '2025-03-007', datum: '2025-03-06', text: 'MUSTER SOFTWARE GMBH', betragCent: 11_900, jahr: 2025, jahrGesperrt: false, hatBeleg: false, gruende: ['Betrag gleich', '3 Tage später', '‚muster‘ im Text'] }],
  ...x,
});
const LISTE: BelegeingangListe = {
  modus: 'manuell', deckelUsd: 2, modell: 'claude-sonnet-5-5', kostenMonatUsd: 0.06, anmeldungFehlt: false,
  eintraege: [
    eintrag({}),
    eintrag({ id: 2, sha256: 'b'.repeat(64), dateiname: 'foto.png', mime: 'image/png', status: 'nicht_erkannt', hinweis: 'Bild ohne Textebene', datum: null, betragCent: null, aussteller: null, rechnungsnummer: null, erkanntDurch: null, stufe: null, kandidaten: [] }),
  ],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function stubEingang() {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const pfad = url.replace(/^\/api/, '');
    const methode = init?.method ?? 'GET';
    if (pfad === '/belegeingang' && methode === 'POST') return json({ art: 'duplikat', ort: 'eingang', eingangId: 1 });
    if (pfad === '/belegeingang') return json(LISTE);
    if (pfad === '/belegeingang/zuordnen-sichere') return json({ zugeordnet: 1 });
    if (pfad.endsWith('/zuordnen')) return json({ belege: [], hingSchon: false });
    if (pfad.endsWith('/lesen')) return json(LISTE.eintraege[1]);
    if (pfad.startsWith('/belegeingang/') && methode === 'DELETE') return json({ ok: true });
    if (pfad.startsWith('/belegeingang/') && methode === 'PATCH') return json(LISTE.eintraege[1]);
    if (pfad.startsWith('/buchungen')) return json([]);
    return json({}, 200);
  });
  vi.stubGlobal('fetch', f);
  return f;
}
const aufrufe = (f: ReturnType<typeof stubEingang>, pfad: string, methode = 'POST') => f.mock.calls.filter(([u, i]) => u === `/api${pfad}` && (i?.method ?? 'GET') === methode);

describe('Seite Belegeingang', () => {
  it('zeigt Belege mit Stufe, Gründen und Kosten des Monats', async () => {
    stubEingang();
    render(huelle(<Belegeingang />, { pfad: '/belegeingang' }));
    expect(await screen.findByRole('heading', { level: 1, name: /Belegeingang/ })).toBeTruthy();
    const zeile = screen.getByRole('listitem', { name: 'rechnung.pdf' });
    expect(within(zeile).getByText('sicher')).toBeTruthy();
    expect(zeile.textContent).toContain('Betrag gleich · 3 Tage später · ‚muster‘ im Text');
    expect(zeile.textContent).toContain('2025-03-007');
    expect(screen.getByText(/0,06 \$ von 2,00 \$ in diesem Monat/)).toBeTruthy();
  });

  it('filtert nach Stufe', async () => {
    stubEingang();
    render(huelle(<Belegeingang />, { pfad: '/belegeingang' }));
    await screen.findByRole('listitem', { name: 'rechnung.pdf' });
    fireEvent.click(screen.getByRole('button', { name: 'nicht erkannt' }));
    expect(screen.queryByRole('listitem', { name: 'rechnung.pdf' })).toBeNull();
    expect(screen.getByRole('listitem', { name: 'foto.png' })).toBeTruthy();
  });

  it('alle sicheren zuordnen, einzeln zuordnen, mit Claude lesen', async () => {
    const f = stubEingang();
    render(huelle(<Belegeingang />, { pfad: '/belegeingang' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alle sicheren zuordnen (1)' }));
    await waitFor(() => expect(aufrufe(f, '/belegeingang/zuordnen-sichere')).toHaveLength(1));
    fireEvent.click(within(screen.getByRole('listitem', { name: 'rechnung.pdf' })).getByRole('button', { name: 'Zuordnen' }));
    await waitFor(() => expect(aufrufe(f, '/belegeingang/1/zuordnen')).toHaveLength(1));
    expect(JSON.parse(aufrufe(f, '/belegeingang/1/zuordnen')[0]![1]!.body as string)).toEqual({ buchungId: 7 });
    fireEvent.click(within(screen.getByRole('listitem', { name: 'foto.png' })).getByRole('button', { name: 'Mit Claude lesen' }));
    await waitFor(() => expect(aufrufe(f, '/belegeingang/2/lesen')).toHaveLength(1));
  });

  it('lädt mehrere Dateien hoch und meldet das Ergebnis je Datei', async () => {
    const f = stubEingang();
    render(huelle(<Belegeingang />, { pfad: '/belegeingang' }));
    const feld = await screen.findByLabelText('Dateien wählen');
    fireEvent.change(feld, { target: { files: [new File(['%PDF-'], 'a.pdf'), new File(['%PDF-'], 'b.pdf')] } });
    await waitFor(() => expect(aufrufe(f, '/belegeingang')).toHaveLength(2));
    expect(await screen.findByText('b.pdf: liegt schon im Eingang')).toBeTruthy();
  });

  it('zwei gleiche Meldungen erzeugen keine doppelten React-Keys', async () => {
    stubEingang();
    const fehlerLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(huelle(<Belegeingang />, { pfad: '/belegeingang' }));
    const feld = await screen.findByLabelText('Dateien wählen');
    fireEvent.change(feld, { target: { files: [new File(['%PDF-'], 'a.pdf'), new File(['%PDF-'], 'a.pdf')] } });
    await waitFor(() => expect(screen.getAllByText('a.pdf: liegt schon im Eingang')).toHaveLength(2));
    expect(fehlerLog.mock.calls.filter((c) => String(c[0]).includes('same key'))).toEqual([]);
    fehlerLog.mockRestore();
  });

  it('Felder ändern und verwerfen', async () => {
    const f = stubEingang();
    vi.stubGlobal('confirm', () => true);
    render(huelle(<Belegeingang />, { pfad: '/belegeingang' }));
    const zeile = await screen.findByRole('listitem', { name: 'foto.png' });
    const betrag = within(zeile).getByLabelText('Betrag');
    fireEvent.change(betrag, { target: { value: '12,50' } });
    fireEvent.blur(betrag);
    await waitFor(() => expect(aufrufe(f, '/belegeingang/2', 'PATCH')).toHaveLength(1));
    expect(JSON.parse(aufrufe(f, '/belegeingang/2', 'PATCH')[0]![1]!.body as string)).toEqual({ betragCent: 1250 });
    fireEvent.click(within(zeile).getByRole('button', { name: 'Verwerfen' }));
    await waitFor(() => expect(aufrufe(f, '/belegeingang/2', 'DELETE')).toHaveLength(1));
  });

  it('ohne Anmeldung ist „Mit Claude lesen“ gesperrt', async () => {
    const f = vi.fn(async () => json({ ...LISTE, anmeldungFehlt: true }));
    vi.stubGlobal('fetch', f);
    render(huelle(<Belegeingang />, { pfad: '/belegeingang' }));
    const zeile = await screen.findByRole('listitem', { name: 'foto.png' });
    expect((within(zeile).getByRole('button', { name: 'Mit Claude lesen' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Keine Anmeldung für Claude/)).toBeTruthy();
  });

  it('Buchung anlegen öffnet die Schublade vorbelegt und ordnet danach zu', async () => {
    const f = stubEingang();
    f.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/belegeingang/2/buchungsvorschlag') return json({ datum: '2025-03-03', text: 'Tankstelle', bruttoCent: 5_000, richtung: 'ausgabe', finanzkonto: '1200', gegenkonto: '4530', steuerschluessel: 'VST19', quelle: 'Vorlage Kfz' });
      if (url === '/api/belegeingang/2/zuordnen') return json({ belege: [], hingSchon: false });
      if (url === '/api/belegeingang' && (init?.method ?? 'GET') === 'GET') return json(LISTE);
      return json({});
    });
    const oeffne = vi.fn();
    render(<ErfassungKontext.Provider value={oeffne}>{huelle(<Belegeingang />, { pfad: '/belegeingang' })}</ErfassungKontext.Provider>);
    fireEvent.click(within(await screen.findByRole('listitem', { name: 'foto.png' })).getByRole('button', { name: 'Buchung anlegen' }));
    await waitFor(() => expect(oeffne).toHaveBeenCalled());
    const start = oeffne.mock.calls[0]![0];
    expect(start).toMatchObject({ titel: 'Buchung aus „foto.png“ (Kontierung Vorlage Kfz)', vorbelegung: { datum: '2025-03-03', text: 'Tankstelle', betrag: '50,00', richtung: 'ausgabe', finanzkonto: '1200', gegenkonto: '4530', steuerschluessel: 'VST19' } });
    await start.nachBuchen({ id: 12 });
    expect(f.mock.calls.some(([u]) => u === '/api/belegeingang/2/zuordnen')).toBe(true);
  });

  it('Ablegen auf eine Buchung ohne Beleg beendet die Hervorhebung der Seite', async () => {
    const f = stubEingang();
    const basis = f.getMockImplementation()!;
    f.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/geschaeftsjahre/2026/abschluss')) return json({ pruefungen: [{ code: 'BELEG_FEHLT', grad: 'hinweis', bereich: 'laufend', text: 'Buchung 2026-03-004 „Hosting“ über 200,00 € hat keinen Beleg', buchungId: 4 }] });
      if (url.startsWith('/api/belegeingang?buchungId=4')) return json({ belege: [], hingSchon: false }, 201);
      return basis(url, init);
    });
    const { container } = render(huelle(<Belegeingang />, { pfad: '/belegeingang' }));
    const zeile = (await screen.findByLabelText('Beleg für Buchung 2026-03-004 „Hosting“ über 200,00 € hat keinen Beleg')).closest('li')!;
    const seite = container.querySelector('section.belegeingang')!;
    fireEvent.dragOver(zeile);
    expect(seite.classList.contains('ziehen')).toBe(false);
    fireEvent.drop(zeile, { dataTransfer: { files: [new File(['%PDF-'], 'h.pdf')] } });
    await waitFor(() => expect(f.mock.calls.some(([u]) => u === '/api/belegeingang?buchungId=4')).toBe(true));
    expect(seite.classList.contains('ziehen')).toBe(false);
  });
});
