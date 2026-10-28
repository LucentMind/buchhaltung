import { describe, expect, it } from 'vitest';
import { pruefeEreignis } from '../src/ereignisse';

describe('Ereignis-Schemas', () => {
  it('akzeptiert gültige Ereignisse jeder Art', () => {
    const gueltig: unknown[] = [
      { art: 'status', status: 'denkt' },
      { art: 'init', sdkSessionId: 's1', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' },
      { art: 'text_delta', nachrichtId: 'n1', text: 'Hal' },
      { art: 'nachricht', nachrichtId: 'n1', text: 'Hallo' },
      { art: 'werkzeug_start', toolUseId: 't1', tool: 'saldenliste', eingabe: { jahr: 2026 } },
      { art: 'werkzeug_ende', toolUseId: 't1', ok: true, ergebnisKurz: '[]', dauerMs: 12 },
      { art: 'freigabe_anfrage', anfrageId: 'a1', toolUseId: 't2', tool: 'konto_anlegen', stufe: 'normal', eingabe: {}, vorschau: null },
      { art: 'freigabe_erledigt', anfrageId: 'a1', ergebnis: 'freigegeben' },
      { art: 'rueckfrage', anfrageId: 'a2', toolUseId: 't3', fragen: [{ question: 'Welches Konto?', header: 'Konto', options: [{ label: '4964', description: 'Software' }, { label: '4980', description: 'Betriebsbedarf' }], multiSelect: false }] },
      { art: 'runde_ende', kostenUsd: 0.01, kostenGesamtUsd: 0.05, tokens: { eingabe: 1, ausgabe: 2, cacheLesen: 3, cacheSchreiben: 4 }, dauerMs: 100, subtype: 'success' },
      { art: 'fehler', code: 'SDK', text: 'kaputt' },
    ];
    for (const e of gueltig) expect(pruefeEreignis(e).art).toBe((e as { art: string }).art);
  });
  it('lehnt unbekannte Arten und fehlende Felder ab', () => {
    expect(() => pruefeEreignis({ art: 'geheim' })).toThrow();
    expect(() => pruefeEreignis({ art: 'werkzeug_ende', toolUseId: 't1' })).toThrow();
  });
});
