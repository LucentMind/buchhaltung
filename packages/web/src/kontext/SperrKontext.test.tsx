// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiFehler } from '../api/client';
import { JahrProvider } from './JahrKontext';
import { SperrProvider, useMitSperrpruefung } from './SperrKontext';

const gesperrt = () =>
  new ApiFehler(423, 'JAHR_GESPERRT', 'gesperrt', { jahr: 2024, abgeschlossenAm: null, ebilanzExportiertAm: null, folgejahre: [] });

let aktion: ReturnType<typeof vi.fn>;
let ergebnis: { wert?: unknown; fehler?: unknown } = {};

function Harness() {
  const mitSperrpruefung = useMitSperrpruefung();
  const [text, setText] = useState('');
  return (
    <>
      <button
        type="button"
        onClick={() => {
          mitSperrpruefung(() => aktion() as Promise<string>).then(
            (w) => { ergebnis = { wert: w }; setText(String(w)); },
            (e) => { ergebnis = { fehler: e }; setText('fehler'); },
          );
        }}
      >
        Aktion
      </button>
      <output data-testid="ergebnis">{text}</output>
    </>
  );
}

function rendern() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <JahrProvider>
          <SperrProvider>
            <Harness />
          </SperrProvider>
        </JahrProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  ergebnis = {};
  aktion = vi.fn().mockRejectedValueOnce(gesperrt()).mockResolvedValue('ok');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const antwort = String(url).endsWith('/entsperren') && init?.method === 'POST' ? { ok: true } : [];
      return new Response(JSON.stringify(antwort), { status: 200, headers: { 'content-type': 'application/json' } });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SperrProvider', () => {
  it('entsperrt nach Bestätigung und wiederholt die Aktion', async () => {
    rendern();
    fireEvent.click(screen.getByRole('button', { name: 'Aktion' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'Beleg nachgereicht' } });
    fireEvent.change(screen.getByLabelText(/Jahreszahl/), { target: { value: '2024' } });
    fireEvent.click(screen.getByRole('button', { name: 'Jahr entsperren' }));
    await waitFor(() => expect(screen.getByTestId('ergebnis').textContent).toBe('ok'));
    expect(aktion).toHaveBeenCalledTimes(2);
    const aufrufe = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));
    expect(aufrufe).toContain('/api/geschaeftsjahre/2024/entsperren');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lehnt bei Abbrechen mit dem ursprünglichen Fehler ab', async () => {
    rendern();
    fireEvent.click(screen.getByRole('button', { name: 'Aktion' }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.getByTestId('ergebnis').textContent).toBe('fehler'));
    expect((ergebnis.fehler as ApiFehler).code).toBe('JAHR_GESPERRT');
    expect(aktion).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lehnt mit dem eigenen Fehler der Wiederholung ab und schließt den Dialog', async () => {
    aktion = vi.fn().mockRejectedValueOnce(gesperrt()).mockRejectedValueOnce(new ApiFehler(422, 'UNGUELTIG', 'kaputt'));
    rendern();
    fireEvent.click(screen.getByRole('button', { name: 'Aktion' }));
    await screen.findByRole('dialog');
    fireEvent.change(screen.getByLabelText('Begründung'), { target: { value: 'Beleg nachgereicht' } });
    fireEvent.change(screen.getByLabelText(/Jahreszahl/), { target: { value: '2024' } });
    fireEvent.click(screen.getByRole('button', { name: 'Jahr entsperren' }));
    await waitFor(() => expect(screen.getByTestId('ergebnis').textContent).toBe('fehler'));
    expect((ergebnis.fehler as ApiFehler).code).toBe('UNGUELTIG');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
