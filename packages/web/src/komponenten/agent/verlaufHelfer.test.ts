import type { AgentNachricht, NummeriertesEreignis } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { ausNachrichten, mergeVerlauf, wendeEreignisAn, type VerlaufEintrag } from './verlaufHelfer';

const n = (id: number, art: AgentNachricht['art'], inhalt: unknown, referenz: string | null = null): AgentNachricht => ({ id, unterhaltungId: 1, folge: id, art, inhalt, referenz, zeitpunkt: '2026-10-28T10:00:00Z' });
/** Verteilendes Omit, damit die Varianten der Ereignis-Union erhalten bleiben. */
type OhneKopf<T> = T extends unknown ? Omit<T, 'nr' | 'unterhaltungId' | 'zeitpunkt'> : never;
const ev = (e: OhneKopf<NummeriertesEreignis>, nr = 1): NummeriertesEreignis => ({ ...e, nr, unterhaltungId: 1, zeitpunkt: '2026-10-28T10:00:00Z' } as NummeriertesEreignis);

describe('verlaufHelfer', () => {
  it('bildet gespeicherte Nachrichten auf Verlaufseinträge ab', () => {
    const e = ausNachrichten([
      n(1, 'nutzer', { text: 'Hallo', anhangIds: [] }),
      n(2, 'werkzeug', { toolUseId: 't1', tool: 'saldenliste', eingabe: { jahr: 2026 }, ok: true, ergebnisKurz: '[]', dauerMs: 5 }, 't1'),
      n(3, 'assistent', { nachrichtId: 'n1', text: 'Fertig' }, 'n1'),
      n(4, 'runde', { kostenUsd: 0.01, tokens: { eingabe: 1, ausgabe: 1, cacheLesen: 0, cacheSchreiben: 0 }, dauerMs: 10, subtype: 'success' }),
    ]);
    expect(e.map((x) => x.typ)).toEqual(['nutzer', 'werkzeug', 'assistent', 'runde']);
    expect(e[2]).toMatchObject({ typ: 'assistent', id: 'n1', text: 'Fertig', fertig: true });
  });

  it('text_delta baut eine Assistentennachricht auf, nachricht schließt sie ab', () => {
    let e: VerlaufEintrag[] = [];
    e = wendeEreignisAn(e, ev({ art: 'text_delta', nachrichtId: 'n1', text: 'Hal' }));
    e = wendeEreignisAn(e, ev({ art: 'text_delta', nachrichtId: 'n1', text: 'lo' }, 2));
    expect(e).toEqual([{ typ: 'assistent', id: 'n1', text: 'Hallo', fertig: false }]);
    e = wendeEreignisAn(e, ev({ art: 'nachricht', nachrichtId: 'n1', text: 'Hallo!' }, 3));
    expect(e).toEqual([{ typ: 'assistent', id: 'n1', text: 'Hallo!', fertig: true }]);
    e = wendeEreignisAn(e, ev({ art: 'nachricht', nachrichtId: 'n1', text: 'Hallo!' }, 4));
    expect(e).toHaveLength(1);
  });

  it('Werkzeugstart und -ende, Freigabe und Erledigung, Rückfrage', () => {
    let e: VerlaufEintrag[] = [];
    e = wendeEreignisAn(e, ev({ art: 'werkzeug_start', toolUseId: 't1', tool: 'saldenliste', eingabe: { jahr: 2026 } }));
    e = wendeEreignisAn(e, ev({ art: 'werkzeug_ende', toolUseId: 't1', ok: false, ergebnisKurz: '{"code":"X"}', dauerMs: 3 }, 2));
    expect(e[0]).toMatchObject({ typ: 'werkzeug', toolUseId: 't1', ok: false, dauerMs: 3 });
    e = wendeEreignisAn(e, ev({ art: 'freigabe_anfrage', anfrageId: 'a1', toolUseId: 't2', tool: 'konto_anlegen', stufe: 'normal', eingabe: { eingabe: {} }, vorschau: null }, 3));
    e = wendeEreignisAn(e, ev({ art: 'freigabe_erledigt', anfrageId: 'a1', ergebnis: 'bearbeitet', eingabe: { eingabe: { name: 'x' } } }, 4));
    expect(e[1]).toMatchObject({ typ: 'freigabe', anfrageId: 'a1', ergebnis: 'bearbeitet', eingabe: { eingabe: { name: 'x' } } });
    e = wendeEreignisAn(e, ev({ art: 'rueckfrage', anfrageId: 'a2', toolUseId: 't3', fragen: [] }, 5));
    e = wendeEreignisAn(e, ev({ art: 'freigabe_erledigt', anfrageId: 'a2', ergebnis: 'beantwortet' }, 6));
    expect(e[2]).toMatchObject({ typ: 'rueckfrage', anfrageId: 'a2', ergebnis: 'beantwortet' });
    e = wendeEreignisAn(e, ev({ art: 'fehler', code: 'SDK', text: 'kaputt' }, 7));
    expect(e[3]).toEqual({ typ: 'fehler', code: 'SDK', text: 'kaputt' });
    e = wendeEreignisAn(e, ev({ art: 'status', status: 'denkt' }, 8));
    expect(e).toHaveLength(4);
  });

  describe('Wiedergabe des Ringpuffers (idempotent gegenüber dem gespeicherten Verlauf)', () => {
    const gespeichert = ausNachrichten([
      n(1, 'nutzer', { text: 'Buche', anhangIds: [] }),
      n(2, 'werkzeug', { toolUseId: 't1', tool: 'saldenliste', eingabe: { jahr: 2026 }, ok: true, ergebnisKurz: '[]', dauerMs: 5 }, 't1'),
      n(3, 'freigabe', { anfrageId: 'a1', tool: 'konto_anlegen', stufe: 'normal', eingabe: { eingabe: {} }, vorschau: null, ergebnis: 'freigegeben' }, 'a1'),
      n(4, 'rueckfrage', { anfrageId: 'a2', fragen: [], ergebnis: 'beantwortet' }, 'a2'),
      n(5, 'assistent', { nachrichtId: 'n1', text: 'Fertig' }, 'n1'),
      n(6, 'runde', { kostenUsd: 0.01, tokens: { eingabe: 1, ausgabe: 1, cacheLesen: 0, cacheSchreiben: 0 }, dauerMs: 10, subtype: 'success' }),
      n(7, 'fehler', { code: 'SDK', text: 'kaputt' }),
    ]);

    it('doppeltes werkzeug_start erzeugt keinen zweiten Schritt und überschreibt das Ergebnis nicht', () => {
      const e = wendeEreignisAn(gespeichert, ev({ art: 'werkzeug_start', toolUseId: 't1', tool: 'saldenliste', eingabe: { jahr: 2026 } }));
      expect(e.filter((x) => x.typ === 'werkzeug')).toHaveLength(1);
      expect(e.find((x) => x.typ === 'werkzeug')).toMatchObject({ ok: true, dauerMs: 5 });
    });

    it('doppelte freigabe_anfrage und rueckfrage erzeugen keine zweite Karte und setzen das Ergebnis nicht zurück', () => {
      let e = wendeEreignisAn(gespeichert, ev({ art: 'freigabe_anfrage', anfrageId: 'a1', toolUseId: 't2', tool: 'konto_anlegen', stufe: 'normal', eingabe: { eingabe: {} }, vorschau: null }));
      e = wendeEreignisAn(e, ev({ art: 'rueckfrage', anfrageId: 'a2', toolUseId: 't3', fragen: [] }, 2));
      expect(e.filter((x) => x.typ === 'freigabe')).toHaveLength(1);
      expect(e.filter((x) => x.typ === 'rueckfrage')).toHaveLength(1);
      expect(e.find((x) => x.typ === 'freigabe')).toMatchObject({ ergebnis: 'freigegeben' });
      expect(e.find((x) => x.typ === 'rueckfrage')).toMatchObject({ ergebnis: 'beantwortet' });
    });

    it('text_delta einer schon abgeschlossenen Nachricht hängt nichts an', () => {
      const e = wendeEreignisAn(gespeichert, ev({ art: 'text_delta', nachrichtId: 'n1', text: 'Fer' }));
      expect(e.find((x) => x.typ === 'assistent')).toMatchObject({ text: 'Fertig', fertig: true });
    });

    it('doppeltes runde_ende und fehler werden nicht erneut angehängt', () => {
      let e = wendeEreignisAn(gespeichert, ev({ art: 'runde_ende', kostenUsd: 0.01, kostenGesamtUsd: 0.01, tokens: { eingabe: 1, ausgabe: 1, cacheLesen: 0, cacheSchreiben: 0 }, dauerMs: 10, subtype: 'success' }));
      e = wendeEreignisAn(e, ev({ art: 'fehler', code: 'SDK', text: 'kaputt' }, 2));
      expect(e).toHaveLength(gespeichert.length);
    });
  });
  describe('mergeVerlauf (Abruf vom Server darf Live-Zustand nicht überschreiben)', () => {
    const tokens = { eingabe: 1, ausgabe: 1, cacheLesen: 0, cacheSchreiben: 0 };
    const persistiert = ausNachrichten([
      n(1, 'nutzer', { text: 'Hallo', anhangIds: [] }),
      n(2, 'werkzeug', { toolUseId: 't1', tool: 'saldenliste', eingabe: {}, ok: null, ergebnisKurz: null, dauerMs: null }, 't1'),
      n(3, 'freigabe', { anfrageId: 'a1', tool: 'konto_anlegen', stufe: 'normal', eingabe: {}, vorschau: null, ergebnis: null }, 'a1'),
    ]);

    it('behält einen laufenden (nicht abgeschlossenen) Assistententext, der nicht gespeichert ist', () => {
      const live: VerlaufEintrag[] = [...persistiert, { typ: 'assistent', id: 'n1', text: 'Teiltext', fertig: false }];
      const e = mergeVerlauf(persistiert, live);
      expect(e[e.length - 1]).toEqual({ typ: 'assistent', id: 'n1', text: 'Teiltext', fertig: false });
    });

    it('gespeicherte, abgeschlossene Nachricht ersetzt den laufenden Text gleicher ID', () => {
      const gespeichert = [...persistiert, ...ausNachrichten([n(4, 'assistent', { nachrichtId: 'n1', text: 'Fertig' }, 'n1')])];
      const e = mergeVerlauf(gespeichert, [...persistiert, { typ: 'assistent', id: 'n1', text: 'Fer', fertig: false }]);
      expect(e.filter((x) => x.typ === 'assistent')).toEqual([{ typ: 'assistent', id: 'n1', text: 'Fertig', fertig: true }]);
    });

    it('übernimmt neueres Live-Ergebnis von Werkzeug und Freigabe, wenn der Abruf noch den offenen Stand hat', () => {
      const live = wendeEreignisAn(wendeEreignisAn(persistiert, ev({ art: 'werkzeug_ende', toolUseId: 't1', ok: true, ergebnisKurz: '[]', dauerMs: 4 })), ev({ art: 'freigabe_erledigt', anfrageId: 'a1', ergebnis: 'freigegeben' }, 2));
      const e = mergeVerlauf(persistiert, live);
      expect(e.find((x) => x.typ === 'werkzeug')).toMatchObject({ ok: true, dauerMs: 4 });
      expect(e.find((x) => x.typ === 'freigabe')).toMatchObject({ ergebnis: 'freigegeben' });
    });

    it('behält Live-Einträge, die der Abruf noch nicht kennt, und eine eben gesendete Nutzernachricht davor', () => {
      const live: VerlaufEintrag[] = [
        ...persistiert,
        { typ: 'nutzer', text: 'Neu', anhangIds: [] },
        { typ: 'werkzeug', toolUseId: 't9', tool: 'x', eingabe: {}, ok: null, ergebnisKurz: null, dauerMs: null },
        { typ: 'runde', kostenUsd: 0.5, tokens, dauerMs: 7, subtype: 'success' },
      ];
      const e = mergeVerlauf(persistiert, live);
      expect(e.map((x) => x.typ)).toEqual(['nutzer', 'werkzeug', 'freigabe', 'nutzer', 'werkzeug', 'runde']);
    });

    it('ist ohne Live-Zustand der gespeicherte Verlauf', () => {
      expect(mergeVerlauf(persistiert, [])).toEqual(persistiert);
    });
  });
});
