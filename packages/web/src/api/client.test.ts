// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiFehler, api } from './client';

afterEach(() => vi.restoreAllMocks());

function antwort(status: number, body?: unknown) {
  return Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
}

describe('api', () => {
  it('ruft /api auf, sendet JSON und liefert die Antwort', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => antwort(201, { id: 1 }));
    const r = await api<{ id: number }>('/buchungen', { method: 'POST', json: { text: 'x' } });
    expect(r).toEqual({ id: 1 });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/buchungen');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"text":"x"}');
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
  });

  it('liefert undefined bei 204', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => antwort(204));
    await expect(api('/buchungen/1', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('wirft ApiFehler mit Code und Details', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => antwort(423, { fehler: { code: 'JAHR_GESPERRT', nachricht: 'gesperrt', details: { jahr: 2024 } } }));
    const p = api('/buchungen', { method: 'POST', json: {} });
    await expect(p).rejects.toMatchObject({ status: 423, code: 'JAHR_GESPERRT', message: 'gesperrt', details: { jahr: 2024 } });
    await expect(p).rejects.toBeInstanceOf(ApiFehler);
  });

  it('sendet ohne json weder Body noch JSON-Header', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => antwort(204));
    await api('/buchungen/1', { method: 'DELETE' });
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).get('content-type')).toBeNull();
  });

  it('wirft ANTWORT bei 200 mit Nicht-JSON-Body', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })));
    const p = api('/x');
    await expect(p).rejects.toMatchObject({ code: 'ANTWORT' });
    await expect(p).rejects.toBeInstanceOf(ApiFehler);
  });

  it('wirft UNBEKANNT mit Status 500 bei Nicht-JSON-Fehlerbody', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(new Response('<html>', { status: 500, headers: { 'content-type': 'text/html' } })));
    const p = api('/x');
    await expect(p).rejects.toMatchObject({ status: 500, code: 'UNBEKANNT' });
    await expect(p).rejects.toBeInstanceOf(ApiFehler);
  });

  it('behält Caller-Header und setzt JSON-Content-Type', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => antwort(200, {}));
    await api('/x', { headers: { 'x-test': '1' }, json: {} });
    const [, init] = fetchMock.mock.calls[0]!;
    const h = new Headers(init?.headers);
    expect(h.get('x-test')).toBe('1');
    expect(h.get('content-type')).toBe('application/json');
  });
});
