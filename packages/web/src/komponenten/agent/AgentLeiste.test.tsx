// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FEHLER_ANMELDUNG_FEHLT } from '@buchhaltung/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentProvider, useAgent } from '../../kontext/AgentKontext';
import { JahrProvider } from '../../kontext/JahrKontext';
import { AgentLeiste } from './AgentLeiste';

class FakeEventSource {
  static instanzen: FakeEventSource[] = [];
  static CLOSED = 2;
  readyState = 1;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  listener = new Map<string, (e: MessageEvent) => void>();
  constructor(public url: string) { FakeEventSource.instanzen.push(this); }
  addEventListener(art: string, fn: (e: MessageEvent) => void) { this.listener.set(art, fn); }
  close() { /* nichts */ }
  sende(art: string, daten: unknown) { this.listener.get(art)?.({ data: JSON.stringify(daten), lastEventId: '1' } as MessageEvent); }
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); FakeEventSource.instanzen = []; localStorage.clear(); });

/** Antworten dürfen Werte oder Funktionen sein (Funktion = bei jedem Abruf neu ausgewertet). */
function stubFetch(antworten: Record<string, unknown>) {
  const aufrufe: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    aufrufe.push({ url, init });
    const schluessel = `${init?.method ?? 'GET'} ${url}`;
    const treffer = Object.entries(antworten).find(([k]) => schluessel === k);
    if (!treffer) return new Response('{"fehler":{"code":"NICHT_GEFUNDEN","nachricht":"nix"}}', { status: 404 });
    const [, wert] = treffer;
    const antwort = typeof wert === 'function' ? (wert as () => unknown)() : wert;
    if (antwort instanceof Response) return antwort;
    return new Response(antwort === null ? null : JSON.stringify(antwort), { status: antwort === null ? 204 : 200 });
  }));
  return aufrufe;
}

const unterhaltung = { id: 1, titel: 'Neue Unterhaltung', sdkSessionId: null, modell: 'claude-opus-5-5', anmeldequelle: 'claude_login', kostenUsd: 0.12, budgetUsd: 5, erstelltAm: '', geaendertAm: '' };
const huelle = (kind: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/buchen']}><JahrProvider><AgentProvider>{kind}</AgentProvider></JahrProvider></MemoryRouter>
  </QueryClientProvider>
);

describe('AgentLeiste', () => {
  it('lädt Unterhaltung und Verlauf, zeigt Kosten und Anmeldequelle, sendet mit Kontext', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    localStorage.setItem('buchhaltung.agent.offen', '1');
    localStorage.setItem('buchhaltung.agent.unterhaltung', '1');
    const aufrufe = stubFetch({
      'GET /api/agent/status': { anmeldequelle: 'claude_login', sdkVersion: null, standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 0 },
      'GET /api/agent/unterhaltungen/1': { unterhaltung, nachrichten: [{ id: 1, unterhaltungId: 1, folge: 1, art: 'nutzer', inhalt: { text: 'Hallo' }, referenz: null, zeitpunkt: '' }], anhaenge: [], offeneAnfragen: [], status: 'bereit' },
      'GET /api/agent/unterhaltungen': [unterhaltung],
      'POST /api/agent/unterhaltungen/1/nachrichten': { ok: true },
    });
    render(huelle(<AgentLeiste />));
    await waitFor(() => expect(screen.getByText('Hallo')).toBeTruthy());
    expect(screen.getByText(/0,12 \$/)).toBeTruthy();
    expect(screen.getByText('Claude-Login')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/Frage oder Auftrag/), { target: { value: 'Wie ist der Bankstand?' } });
    fireEvent.keyDown(screen.getByPlaceholderText(/Frage oder Auftrag/), { key: 'Enter' });
    await waitFor(() => expect(aufrufe.some((a) => a.url === '/api/agent/unterhaltungen/1/nachrichten')).toBe(true));
    const post = aufrufe.find((a) => a.url === '/api/agent/unterhaltungen/1/nachrichten')!;
    expect(JSON.parse(post.init!.body as string)).toEqual({ text: 'Wie ist der Bankstand?', anhangIds: [], kontext: { jahr: new Date().getFullYear(), seite: '/buchen' } });
    expect(screen.getByText('Wie ist der Bankstand?')).toBeTruthy();
    FakeEventSource.instanzen[0]!.sende('text_delta', { nr: 1, unterhaltungId: 1, zeitpunkt: '', art: 'text_delta', nachrichtId: 'n1', text: 'Der Saldo' });
    await waitFor(() => expect(screen.getByText(/Der Saldo/)).toBeTruthy());
    FakeEventSource.instanzen[0]!.sende('status', { nr: 2, unterhaltungId: 1, zeitpunkt: '', art: 'status', status: 'denkt' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stopp' })).toBeTruthy());
  });

  it('legt beim ersten Senden eine Unterhaltung an', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    localStorage.setItem('buchhaltung.agent.offen', '1');
    const aufrufe = stubFetch({
      'GET /api/agent/status': { anmeldequelle: 'unbekannt', sdkVersion: null, standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 0 },
      'GET /api/agent/unterhaltungen': [],
      'POST /api/agent/unterhaltungen': { ...unterhaltung, id: 7 },
      'GET /api/agent/unterhaltungen/7': { unterhaltung: { ...unterhaltung, id: 7 }, nachrichten: [], anhaenge: [], offeneAnfragen: [], status: 'bereit' },
      'POST /api/agent/unterhaltungen/7/nachrichten': { ok: true },
    });
    render(huelle(<AgentLeiste />));
    await waitFor(() => expect(screen.getByPlaceholderText(/Frage oder Auftrag/)).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText(/Frage oder Auftrag/), { target: { value: 'Hallo' } });
    fireEvent.keyDown(screen.getByPlaceholderText(/Frage oder Auftrag/), { key: 'Enter' });
    await waitFor(() => expect(aufrufe.some((a) => a.url === '/api/agent/unterhaltungen/7/nachrichten')).toBe(true));
    expect(localStorage.getItem('buchhaltung.agent.unterhaltung')).toBe('7');
    // Die eben gesendete Nachricht bleibt trotz Abruf des (noch leeren) Verlaufs sichtbar.
    await waitFor(() => expect(aufrufe.some((a) => a.url === '/api/agent/unterhaltungen/7')).toBe(true));
    expect(screen.getByText('Hallo', { selector: '.agent-nachricht' })).toBeTruthy();
  });

  it('vergisst eine gemerkte Unterhaltung, die der Server nicht mehr kennt, und legt beim Senden eine neue an', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    localStorage.setItem('buchhaltung.agent.offen', '1');
    localStorage.setItem('buchhaltung.agent.unterhaltung', '1');
    const aufrufe = stubFetch({
      'GET /api/agent/status': { anmeldequelle: 'unbekannt', sdkVersion: null, standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 0 },
      'GET /api/agent/unterhaltungen': [],
      'GET /api/agent/unterhaltungen/1': new Response('{"fehler":{"code":"NICHT_GEFUNDEN","nachricht":"Unterhaltung 1 nicht gefunden"}}', { status: 404 }),
      'POST /api/agent/unterhaltungen': { ...unterhaltung, id: 7 },
      'GET /api/agent/unterhaltungen/7': { unterhaltung: { ...unterhaltung, id: 7 }, nachrichten: [], anhaenge: [], offeneAnfragen: [], status: 'bereit' },
      'POST /api/agent/unterhaltungen/7/nachrichten': { ok: true },
    });
    const { container } = render(huelle(<AgentLeiste />));
    await waitFor(() => expect(localStorage.getItem('buchhaltung.agent.unterhaltung')).toBeNull());
    fireEvent.change(screen.getByPlaceholderText(/Frage oder Auftrag/), { target: { value: 'Hallo' } });
    fireEvent.keyDown(screen.getByPlaceholderText(/Frage oder Auftrag/), { key: 'Enter' });
    await waitFor(() => expect(aufrufe.some((a) => a.url === '/api/agent/unterhaltungen/7/nachrichten')).toBe(true));
    expect(aufrufe.some((a) => a.url === '/api/agent/unterhaltungen/1/nachrichten')).toBe(false);
    expect(container.querySelector('p.agent-fehler')).toBeNull();
  });

  describe('Anhänge, Schnellaktionen, Budget', () => {
    const anhang = { id: 4, unterhaltungId: 1, dateiname: 'rechnung.pdf', mime: 'application/pdf', groesseBytes: 2048, belegSha256: null, erstelltAm: '' };
    const detail = { unterhaltung, nachrichten: [], anhaenge: [], offeneAnfragen: [], status: 'bereit' };
    function einrichten(extra: Record<string, unknown> = {}) {
      vi.stubGlobal('EventSource', FakeEventSource);
      localStorage.setItem('buchhaltung.agent.offen', '1');
      localStorage.setItem('buchhaltung.agent.unterhaltung', '1');
      return stubFetch({
        'GET /api/agent/status': { anmeldequelle: 'claude_login', sdkVersion: null, standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 0 },
        'GET /api/agent/unterhaltungen/1': detail,
        'GET /api/agent/unterhaltungen': [unterhaltung],
        'POST /api/agent/unterhaltungen/1/nachrichten': { ok: true },
        ...extra,
      });
    }

    it('lädt Anhänge hoch, sendet ihre IDs mit der Nachricht und leert danach die Chips', async () => {
      const aufrufe = einrichten({ 'POST /api/agent/unterhaltungen/1/anhaenge': anhang });
      render(huelle(<AgentLeiste />));
      await waitFor(() => expect(screen.getByLabelText('Datei anhängen')).toBeTruthy());
      fireEvent.change(screen.getByLabelText('Datei anhängen'), { target: { files: [new File(['%PDF-1.4'], 'rechnung.pdf', { type: 'application/pdf' })] } });
      await waitFor(() => expect(screen.getByText('rechnung.pdf')).toBeTruthy());
      fireEvent.change(screen.getByPlaceholderText(/Frage oder Auftrag/), { target: { value: 'Bitte buchen' } });
      fireEvent.keyDown(screen.getByPlaceholderText(/Frage oder Auftrag/), { key: 'Enter' });
      await waitFor(() => expect(aufrufe.some((a) => a.url === '/api/agent/unterhaltungen/1/nachrichten')).toBe(true));
      const post = aufrufe.find((a) => a.url === '/api/agent/unterhaltungen/1/nachrichten')!;
      expect(JSON.parse(post.init!.body as string).anhangIds).toEqual([4]);
      expect(document.querySelector('.agent-nachricht.nutzer .agent-anhang-zeile')?.textContent).toBe('1 Anhang');
      await waitFor(() => expect(screen.queryByRole('button', { name: 'rechnung.pdf entfernen' })).toBeNull());
    });

    it('nimmt eine auf die Leiste gezogene Datei an und zeigt währenddessen die Ablage', async () => {
      const aufrufe = einrichten({ 'POST /api/agent/unterhaltungen/1/anhaenge': anhang });
      const { container } = render(huelle(<AgentLeiste />));
      const leiste = container.querySelector('aside.agent-leiste')!;
      const dataTransfer = { types: ['Files'], files: [new File(['%PDF-1.4'], 'rechnung.pdf', { type: 'application/pdf' })] };
      fireEvent.dragEnter(leiste, { dataTransfer });
      expect(container.querySelector('.agent-ablage')).not.toBeNull();
      fireEvent.drop(leiste, { dataTransfer });
      expect(container.querySelector('.agent-ablage')).toBeNull();
      await waitFor(() => expect(screen.getByText('rechnung.pdf')).toBeTruthy());
      expect(aufrufe.some((a) => a.url === '/api/agent/unterhaltungen/1/anhaenge')).toBe(true);
    });

    it('zeigt Vorschläge in einer laufenden Unterhaltung erst auf Wunsch', async () => {
      einrichten({ 'GET /api/agent/unterhaltungen/1': { ...detail, nachrichten: [{ id: 1, unterhaltungId: 1, folge: 1, art: 'nutzer', inhalt: { text: 'Hallo' }, referenz: null, zeitpunkt: '' }] } });
      render(huelle(<AgentLeiste />));
      await waitFor(() => expect(screen.getByText('Hallo')).toBeTruthy());
      expect(screen.queryByRole('button', { name: 'Ich möchte eine Buchung erfassen.' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Vorschläge' }));
      expect(screen.getByRole('button', { name: 'Ich möchte eine Buchung erfassen.' })).toBeTruthy();
    });

    it('behält die Chips, wenn das Senden scheitert, und entfernt einzelne auf Wunsch', async () => {
      einrichten({
        'POST /api/agent/unterhaltungen/1/anhaenge': anhang,
        'POST /api/agent/unterhaltungen/1/nachrichten': new Response('{"fehler":{"code":"INTERN","nachricht":"kaputt"}}', { status: 500 }),
      });
      render(huelle(<AgentLeiste />));
      await waitFor(() => expect(screen.getByLabelText('Datei anhängen')).toBeTruthy());
      fireEvent.change(screen.getByLabelText('Datei anhängen'), { target: { files: [new File(['%PDF-1.4'], 'rechnung.pdf', { type: 'application/pdf' })] } });
      await waitFor(() => expect(screen.getByText('rechnung.pdf')).toBeTruthy());
      fireEvent.change(screen.getByPlaceholderText(/Frage oder Auftrag/), { target: { value: 'Bitte buchen' } });
      fireEvent.keyDown(screen.getByPlaceholderText(/Frage oder Auftrag/), { key: 'Enter' });
      await waitFor(() => expect(screen.getByText('kaputt', { exact: false })).toBeTruthy());
      expect(screen.getByRole('button', { name: 'rechnung.pdf entfernen' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'rechnung.pdf entfernen' }));
      expect(screen.queryByText('rechnung.pdf')).toBeNull();
    });

    it('zeigt Schnellaktionen der aktuellen Seite und sendet sie mit einem Klick', async () => {
      const aufrufe = einrichten();
      render(huelle(<AgentLeiste />));
      const knopf = await screen.findByRole('button', { name: 'Ich möchte eine Buchung erfassen.' });
      fireEvent.click(knopf);
      await waitFor(() => expect(aufrufe.some((a) => a.url === '/api/agent/unterhaltungen/1/nachrichten')).toBe(true));
      const post = aufrufe.find((a) => a.url === '/api/agent/unterhaltungen/1/nachrichten')!;
      expect(JSON.parse(post.init!.body as string).text).toBe('Ich möchte eine Buchung erfassen.');
    });

    it('erhöht bei erreichtem Budget das Budget um 5 $ und lädt die Unterhaltung neu', async () => {
      let abrufe = 0;
      const aufrufe = einrichten({
        'GET /api/agent/unterhaltungen/1': () => { abrufe += 1; return { ...detail, nachrichten: [{ id: 1, unterhaltungId: 1, folge: 1, art: 'fehler', inhalt: { code: 'ERROR_MAX_BUDGET_USD', text: 'Budget erreicht' }, referenz: null, zeitpunkt: '' }] }; },
        'PATCH /api/agent/unterhaltungen/1': { ...unterhaltung, budgetUsd: 10 },
      });
      render(huelle(<AgentLeiste />));
      fireEvent.click(await screen.findByRole('button', { name: 'Budget um 5 $ erhöhen' }));
      await waitFor(() => expect(aufrufe.some((a) => a.init?.method === 'PATCH')).toBe(true));
      expect(JSON.parse(aufrufe.find((a) => a.init?.method === 'PATCH')!.init!.body as string)).toEqual({ budgetUsd: 10 });
      await waitFor(() => expect(abrufe).toBeGreaterThan(1));
    });
  });

  describe('Resynchronisation, Wiedergabe und Zustandswechsel', () => {
    const jetzt = () => new Date().toISOString();
    const ALT = '2020-01-01T00:00:00.000Z';
    const tokens = { eingabe: 1, ausgabe: 1, cacheLesen: 0, cacheSchreiben: 0 };
    const nutzer = (text: string) => ({ id: 1, unterhaltungId: 1, folge: 1, art: 'nutzer', inhalt: { text }, referenz: null, zeitpunkt: '' });
    const detailMit = (nachrichten: unknown[], kostenUsd = 0.12) => ({ unterhaltung: { ...unterhaltung, kostenUsd }, nachrichten, anhaenge: [], offeneAnfragen: [], status: 'bereit' });
    const zaehle = (aufrufe: { url: string }[], url: string) => aufrufe.filter((a) => a.url === url).length;
    const DETAIL = '/api/agent/unterhaltungen/1';
    const warte = (ms: number) => new Promise((r) => setTimeout(r, ms));

    function einrichten(kosten: () => number = () => 0.12, offen = true) {
      vi.stubGlobal('EventSource', FakeEventSource);
      if (offen) localStorage.setItem('buchhaltung.agent.offen', '1');
      localStorage.setItem('buchhaltung.agent.unterhaltung', '1');
      return stubFetch({
        'GET /api/agent/status': { anmeldequelle: 'claude_login', sdkVersion: null, standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 0 },
        'GET /api/agent/unterhaltungen/1': () => detailMit([nutzer('Hallo')], kosten()),
        'GET /api/agent/unterhaltungen': [unterhaltung],
      });
    }

    it('holt den Zustand nach einem Verbindungsabriss neu und verliert dabei den laufenden Text nicht', async () => {
      let kosten = 0.12;
      const aufrufe = einrichten(() => kosten);
      render(huelle(<AgentLeiste />));
      await waitFor(() => expect(screen.getByText('Hallo')).toBeTruthy());
      const es = FakeEventSource.instanzen[0]!;
      es.sende('text_delta', { nr: 1, unterhaltungId: 1, zeitpunkt: jetzt(), art: 'text_delta', nachrichtId: 'n1', text: 'Teiltext' });
      await waitFor(() => expect(screen.getByText(/Teiltext/)).toBeTruthy());
      expect(zaehle(aufrufe, DETAIL)).toBe(1);
      kosten = 0.5;
      es.onerror?.();
      expect(zaehle(aufrufe, DETAIL)).toBe(1);
      es.onopen?.();
      await waitFor(() => expect(zaehle(aufrufe, DETAIL)).toBe(2));
      await waitFor(() => expect(screen.getByText(/0,50 \$/)).toBeTruthy());
      expect(screen.getByText(/Teiltext/)).toBeTruthy();
    });

    it('der erste Verbindungsaufbau löst keinen zusätzlichen Abruf aus', async () => {
      const aufrufe = einrichten();
      render(huelle(<AgentLeiste />));
      await waitFor(() => expect(screen.getByText('Hallo')).toBeTruthy());
      FakeEventSource.instanzen[0]!.onopen?.();
      await warte(30);
      expect(zaehle(aufrufe, DETAIL)).toBe(1);
    });

    it('wiedergegebene alte Ereignisse zeigen kein Fehlerbanner und stoßen keine Aktualisierung an, Live-Ereignisse schon', async () => {
      const aufrufe = einrichten();
      const { container } = render(huelle(<AgentLeiste />));
      await waitFor(() => expect(screen.getByText('Hallo')).toBeTruthy());
      const es = FakeEventSource.instanzen[0]!;
      es.sende('fehler', { nr: 1, unterhaltungId: 1, zeitpunkt: ALT, art: 'fehler', code: 'SDK', text: 'alter Fehler' });
      es.sende('runde_ende', { nr: 2, unterhaltungId: 1, zeitpunkt: ALT, art: 'runde_ende', kostenUsd: 0.1, kostenGesamtUsd: 0.1, tokens, dauerMs: 5, subtype: 'success' });
      await waitFor(() => expect(screen.getByText('alter Fehler')).toBeTruthy()); // im Verlauf ja
      expect(container.querySelector('p.agent-fehler')).toBeNull(); // als Banner nein
      await warte(30);
      expect(zaehle(aufrufe, DETAIL)).toBe(1);
      es.sende('fehler', { nr: 3, unterhaltungId: 1, zeitpunkt: jetzt(), art: 'fehler', code: 'SDK', text: 'neuer Fehler' });
      await waitFor(() => expect(container.querySelector('p.agent-fehler')?.textContent).toContain('neuer Fehler'));
      es.sende('runde_ende', { nr: 4, unterhaltungId: 1, zeitpunkt: jetzt(), art: 'runde_ende', kostenUsd: 0.2, kostenGesamtUsd: 0.2, tokens, dauerMs: 6, subtype: 'success' });
      await waitFor(() => expect(zaehle(aufrufe, DETAIL)).toBe(2));
    });

    it('Wechsel zu „Neue Unterhaltung“ setzt Status, Kosten, Banner und Verlauf zurück', async () => {
      einrichten();
      const { container } = render(huelle(<AgentLeiste />));
      await waitFor(() => expect(screen.getByText('Hallo')).toBeTruthy());
      const es = FakeEventSource.instanzen[0]!;
      es.sende('status', { nr: 1, unterhaltungId: 1, zeitpunkt: jetzt(), art: 'status', status: 'denkt' });
      es.sende('fehler', { nr: 2, unterhaltungId: 1, zeitpunkt: jetzt(), art: 'fehler', code: 'SDK', text: 'kaputt' });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Stopp' })).toBeTruthy());
      expect(container.querySelector('p.agent-fehler')).not.toBeNull();
      fireEvent.change(screen.getByLabelText('Unterhaltung'), { target: { value: '' } });
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Stopp' })).toBeNull());
      expect(container.querySelector('p.agent-fehler')).toBeNull();
      expect(screen.queryByText('Hallo')).toBeNull();
      expect(screen.getByText(/0,00 \$/)).toBeTruthy();
      expect(localStorage.getItem('buchhaltung.agent.unterhaltung')).toBeNull();
    });

    it('bleibt bei geschlossener Leiste eingehängt (versteckt) und hält Stream und Zähler offener Freigaben aktuell', async () => {
      vi.stubGlobal('EventSource', FakeEventSource);
      localStorage.setItem('buchhaltung.agent.unterhaltung', '1'); // Leiste zu
      const freigabe = { id: 2, unterhaltungId: 1, folge: 2, art: 'freigabe', inhalt: { anfrageId: 'a1', tool: 'konto_anlegen', stufe: 'normal', eingabe: {}, vorschau: null, ergebnis: null }, referenz: 'a1', zeitpunkt: '' };
      stubFetch({
        'GET /api/agent/status': { anmeldequelle: 'claude_login', sdkVersion: null, standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 0 },
        'GET /api/agent/unterhaltungen/1': detailMit([freigabe]),
        'GET /api/agent/unterhaltungen': [unterhaltung],
      });
      function Abzeichen() { return <span data-testid="abzeichen">{useAgent().offeneFreigaben}</span>; }
      const { container } = render(huelle(<><AgentLeiste /><Abzeichen /></>));
      await waitFor(() => expect(screen.getByTestId('abzeichen').textContent).toBe('1'));
      expect(container.querySelector('aside')?.hasAttribute('hidden')).toBe(true);
      const es = FakeEventSource.instanzen[0]!;
      es.sende('freigabe_anfrage', { nr: 1, unterhaltungId: 1, zeitpunkt: jetzt(), art: 'freigabe_anfrage', anfrageId: 'a2', toolUseId: 't2', tool: 'konto_anlegen', stufe: 'normal', eingabe: {}, vorschau: null });
      await waitFor(() => expect(screen.getByTestId('abzeichen').textContent).toBe('2'));
      es.sende('freigabe_erledigt', { nr: 2, unterhaltungId: 1, zeitpunkt: jetzt(), art: 'freigabe_erledigt', anfrageId: 'a2', ergebnis: 'verfallen' });
      await waitFor(() => expect(screen.getByTestId('abzeichen').textContent).toBe('1'));
    });

    it('markiert eine Karte bei 409 FREIGABE_VERFALLEN als verfallen, ohne Fehlerbanner', async () => {
      vi.stubGlobal('EventSource', FakeEventSource);
      localStorage.setItem('buchhaltung.agent.offen', '1');
      localStorage.setItem('buchhaltung.agent.unterhaltung', '1');
      const freigabe = { id: 2, unterhaltungId: 1, folge: 2, art: 'freigabe', inhalt: { anfrageId: 'a1', tool: 'konto_anlegen', stufe: 'normal', eingabe: { eingabe: { nummer: '4964' } }, vorschau: null, ergebnis: null }, referenz: 'a1', zeitpunkt: '' };
      const aufrufe = stubFetch({
        'GET /api/agent/status': { anmeldequelle: 'claude_login', sdkVersion: null, standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 0 },
        'GET /api/agent/unterhaltungen/1': detailMit([freigabe]),
        'GET /api/agent/unterhaltungen': [unterhaltung],
        'POST /api/agent/unterhaltungen/1/freigaben/a1': () => new Response('{"fehler":{"code":"FREIGABE_VERFALLEN","nachricht":"Anfrage ist verfallen"}}', { status: 409 }),
      });
      function Abzeichen() { return <span data-testid="abzeichen">{useAgent().offeneFreigaben}</span>; }
      const { container } = render(huelle(<><AgentLeiste /><Abzeichen /></>));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Freigeben' })).toBeTruthy());
      expect(screen.getByTestId('abzeichen').textContent).toBe('1');
      fireEvent.click(screen.getByRole('button', { name: 'Freigeben' }));
      await waitFor(() => expect(screen.getByText('verfallen')).toBeTruthy());
      expect(screen.queryByRole('button', { name: 'Freigeben' })).toBeNull();
      expect(container.querySelector('p.agent-fehler')).toBeNull();
      expect(screen.getByTestId('abzeichen').textContent).toBe('0');
      expect(aufrufe.some((a) => a.url === '/api/agent/unterhaltungen/1/freigaben/a1')).toBe(true);
    });

    it('behält bei fehlgeschlagenem Senden den Text, entfernt den Nutzereintrag und zeigt den Fehler', async () => {
      einrichten();
      const { container } = render(huelle(<AgentLeiste />));
      await waitFor(() => expect(screen.getByText('Hallo')).toBeTruthy());
      const feld = screen.getByPlaceholderText(/Frage oder Auftrag/) as HTMLTextAreaElement;
      fireEvent.change(feld, { target: { value: 'Wird nicht ankommen' } });
      fireEvent.keyDown(feld, { key: 'Enter' }); // POST ist nicht gestubbt -> 404 "nix"
      await waitFor(() => expect(container.querySelector('p.agent-fehler')?.textContent).toContain('nix'));
      expect(feld.value).toBe('Wird nicht ankommen');
      expect(container.querySelectorAll('.agent-nachricht.nutzer')).toHaveLength(1); // nur das gespeicherte „Hallo“
      expect(screen.queryByRole('button', { name: 'Stopp' })).toBeNull();
    });

    it('Senden während einer offenen Freigabe lässt den Status auf wartet_auf_freigabe', async () => {
      vi.stubGlobal('EventSource', FakeEventSource);
      localStorage.setItem('buchhaltung.agent.offen', '1');
      localStorage.setItem('buchhaltung.agent.unterhaltung', '1');
      const freigabe = { id: 2, unterhaltungId: 1, folge: 2, art: 'freigabe', inhalt: { anfrageId: 'a1', tool: 'konto_anlegen', stufe: 'normal', eingabe: {}, vorschau: null, ergebnis: null }, referenz: 'a1', zeitpunkt: '' };
      const aufrufe = stubFetch({
        'GET /api/agent/status': { anmeldequelle: 'claude_login', sdkVersion: null, standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 1 },
        'GET /api/agent/unterhaltungen/1': { ...detailMit([freigabe]), status: 'wartet_auf_freigabe' },
        'GET /api/agent/unterhaltungen': [unterhaltung],
        'POST /api/agent/unterhaltungen/1/nachrichten': { ok: true },
      });
      const { container } = render(huelle(<AgentLeiste />));
      await waitFor(() => expect(container.querySelector('.status-wartet_auf_freigabe')).not.toBeNull());
      const feld = screen.getByPlaceholderText(/Frage oder Auftrag/);
      fireEvent.change(feld, { target: { value: 'Und noch was' } });
      fireEvent.keyDown(feld, { key: 'Enter' });
      expect(container.querySelector('.status-denkt')).toBeNull();
      await waitFor(() => expect(aufrufe.some((a) => a.url === '/api/agent/unterhaltungen/1/nachrichten')).toBe(true));
      await waitFor(() => expect(screen.getByText('Und noch was')).toBeTruthy());
      expect(container.querySelector('.status-wartet_auf_freigabe')).not.toBeNull();
      expect(container.querySelector('.status-denkt')).toBeNull();
    });

    it('fehler ANMELDUNG_FEHLT zeigt Badge und Banner mit Anleitung', async () => {
      einrichten();
      const { container } = render(huelle(<AgentLeiste />));
      await waitFor(() => expect(screen.getByText('Hallo')).toBeTruthy());
      expect(container.querySelector('.sperr-banner')).toBeNull();
      FakeEventSource.instanzen[0]!.sende('fehler', { nr: 1, unterhaltungId: 1, zeitpunkt: jetzt(), art: 'fehler', code: FEHLER_ANMELDUNG_FEHLT, text: 'Anmeldung fehlt oder ist abgelaufen.' });
      await waitFor(() => expect(container.querySelector('.sperr-banner')?.textContent).toContain('claude auth login'));
      expect(screen.getByText('Anmeldung fehlt', { selector: '.badge' })).toBeTruthy();
    });
  });

  describe('Breite und Schließen', () => {
    function einrichtenLeer() {
      vi.stubGlobal('EventSource', FakeEventSource);
      localStorage.setItem('buchhaltung.agent.offen', '1');
      stubFetch({
        'GET /api/agent/status': { anmeldequelle: 'claude_login', sdkVersion: null, standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 0 },
        'GET /api/agent/unterhaltungen': [],
      });
    }

    it('ändert die Breite per Tastatur am Griff, merkt sie sich und setzt sie per Doppelklick zurück', () => {
      einrichtenLeer();
      vi.stubGlobal('innerWidth', 1600);
      const { container } = render(huelle(<AgentLeiste />));
      const griff = screen.getByRole('separator', { name: 'Breite des Assistenten' });
      const leiste = container.querySelector<HTMLElement>('aside.agent-leiste')!;
      expect(griff.getAttribute('aria-valuenow')).toBe('420');
      fireEvent.keyDown(griff, { key: 'ArrowLeft' });
      expect(griff.getAttribute('aria-valuenow')).toBe('444');
      expect(leiste.style.getPropertyValue('--agent-breite')).toBe('444px');
      expect(localStorage.getItem('buchhaltung.agent.breite')).toBe('444');
      fireEvent.keyDown(griff, { key: 'End' });
      expect(griff.getAttribute('aria-valuenow')).toBe('948'); // 1600 − Navigation − 420 px Mindestinhalt
      fireEvent.doubleClick(griff);
      expect(griff.getAttribute('aria-valuenow')).toBe('420');
    });

    it('ändert die Breite per Ziehen nach links', () => {
      einrichtenLeer();
      vi.stubGlobal('innerWidth', 1600);
      // jsdom kennt kein PointerEvent; MouseEvent trägt clientX und button.
      vi.stubGlobal('PointerEvent', class extends MouseEvent {});
      render(huelle(<AgentLeiste />));
      const griff = screen.getByRole('separator', { name: 'Breite des Assistenten' });
      fireEvent.pointerDown(griff, { button: 0, clientX: 1000 });
      fireEvent.pointerMove(window, { clientX: 900 });
      fireEvent.pointerUp(window);
      expect(griff.getAttribute('aria-valuenow')).toBe('520');
      fireEvent.pointerMove(window, { clientX: 500 });
      expect(griff.getAttribute('aria-valuenow')).toBe('520'); // nach dem Loslassen keine Änderung mehr
    });

    it('zieht von der sichtbaren Breite aus, wenn das Fenster die gespeicherte begrenzt', () => {
      einrichtenLeer();
      localStorage.setItem('buchhaltung.agent.breite', '600');
      vi.stubGlobal('innerWidth', 1024); // höchstens 1024 − 232 − 420 = 372 px
      vi.stubGlobal('PointerEvent', class extends MouseEvent {});
      render(huelle(<AgentLeiste />));
      const griff = screen.getByRole('separator', { name: 'Breite des Assistenten' });
      expect(griff.getAttribute('aria-valuenow')).toBe('372');
      expect(griff.getAttribute('aria-valuemax')).toBe('372');
      fireEvent.pointerDown(griff, { button: 0, clientX: 600 });
      fireEvent.pointerMove(window, { clientX: 640 });
      fireEvent.pointerUp(window);
      expect(griff.getAttribute('aria-valuenow')).toBe('332');
    });

    it('schließt die Leiste über den Knopf im Kopf', () => {
      einrichtenLeer();
      const { container } = render(huelle(<AgentLeiste />));
      fireEvent.click(screen.getByRole('button', { name: 'Assistent schließen' }));
      expect(container.querySelector<HTMLElement>('aside.agent-leiste')!.hidden).toBe(true);
      expect(localStorage.getItem('buchhaltung.agent.offen')).toBe('0');
    });
  });
});
