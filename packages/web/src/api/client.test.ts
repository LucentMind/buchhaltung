// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiFehler } from './client';

afterEach(() => { vi.unstubAllGlobals(); });

const antwortet = (fehler: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ fehler }), { status: 400 })));
const fehlerVon = (p: Promise<unknown>) => p.then(() => { throw new Error('erwartet Fehler'); }, (e: ApiFehler) => e);

describe('api', () => {
  it('nennt bei Validierungsfehlern des Servers, was ungültig ist', async () => {
    antwortet({ code: 'VALIDIERUNG', nachricht: 'Eingabe ungültig', details: { formErrors: ['Jeder Steuersatz darf nur einmal vorkommen'], fieldErrors: { plz: ['Postleitzahl hat fünf Ziffern'], text: ['Zu lang', 'Zu kurz'] } } });
    const e = await fehlerVon(api('/x'));
    expect(e.code).toBe('VALIDIERUNG');
    expect(e.message).toBe('Jeder Steuersatz darf nur einmal vorkommen; plz: Postleitzahl hat fünf Ziffern; text: Zu lang');
  });

  it('behält die Nachricht, wenn der Server keine Einzelheiten nennt', async () => {
    antwortet({ code: 'VALIDIERUNG', nachricht: 'Eingabe ungültig' });
    expect((await fehlerVon(api('/x'))).message).toBe('Eingabe ungültig');
  });

  it('lässt Nachrichten anderer Fehlerarten unverändert', async () => {
    antwortet({ code: 'JAHR_GESPERRT', nachricht: 'Jahr gesperrt', details: { jahr: 2023 } });
    const e = await fehlerVon(api('/x'));
    expect(e.message).toBe('Jahr gesperrt');
    expect(e.details).toEqual({ jahr: 2023 });
  });
});
