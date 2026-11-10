import { describe, expect, it } from 'vitest';
import { PortFehler } from '../src/port';
import { buchungVorschau, leseTools } from '../src/werkzeuge/lesen';
import { projektTools } from '../src/werkzeuge/projekte';
import { rechnungsTools } from '../src/werkzeuge/rechnungen';
import { LESE_TOOLS } from '../src/werkzeuge/stufen';
import { FakePort } from './fakePort';

// Die Elemente von leseTools() haben je eigene Eingabetypen; im Test wird untypisiert aufgerufen.
interface Ergebnis {
  content: { type: string; text?: string }[];
  isError?: boolean;
}
interface Tool {
  name: string;
  annotations?: { readOnlyHint?: boolean };
  handler: (args: any, extra: unknown) => Promise<Ergebnis>; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const hole = (tools: Tool[], name: string) => {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Error(`Tool ${name} fehlt`);
  return t;
};
const text = (r: Ergebnis) => r.content.map((c) => c.text ?? '').join('');

describe('lesende Tools', () => {
  it('definiert genau die LESE_TOOLS, alle readOnly', () => {
    const port = new FakePort();
    const tools = [...leseTools(port), ...(rechnungsTools(port) as Tool[]).filter((t) => t.annotations?.readOnlyHint), ...(projektTools(port) as Tool[]).filter((t) => t.annotations?.readOnlyHint)];
    expect(tools.map((t) => t.name)).toEqual([...LESE_TOOLS]);
    for (const t of tools) expect((t as Tool).annotations?.readOnlyHint).toBe(true);
  });

  it('konten_liste filtert nach Suche und ruft den Port mit nurAktive', async () => {
    const port = new FakePort();
    const r = await hole(leseTools(port), 'konten_liste').handler({ nurAktive: true, suche: 'soft' }, {});
    expect(port.aufrufe[0]).toEqual({ methode: 'konten', args: [true] });
    const konten = JSON.parse(text(r)) as { nummer: string }[];
    expect(konten.map((k) => k.nummer)).toEqual(['4964']);
  });

  it('buchungen_suchen begrenzt limit auf 200 und reicht Filter durch', async () => {
    const port = new FakePort();
    await hole(leseTools(port), 'buchungen_suchen').handler({ jahr: 2026, text: 'Adobe', limit: 999 }, {});
    expect(port.aufrufe[0]).toEqual({ methode: 'buchungenSuchen', args: [{ jahr: 2026, text: 'Adobe', konto: undefined, von: undefined, bis: undefined, betragCent: undefined, limit: 200 }] });
  });

  it('buchung_vorschau rechnet Reverse Charge mit Kontonamen und schreibt nichts', async () => {
    const port = new FakePort();
    const r = await hole(leseTools(port), 'buchung_vorschau').handler(
      { eingabe: { art: 'einfach', datum: '2026-03-12', text: 'Adobe', richtung: 'ausgabe', bruttoCent: 5999, finanzkonto: '1200', gegenkonto: '4964', steuerschluessel: 'RC19_EU', vorlageId: null } },
      {},
    );
    const v = JSON.parse(text(r));
    expect(v.belegnummer).toBe('2026-03-002');
    expect(v.zeilen.map((z: { konto: string; seite: string; betragCent: number; kontoName: string }) => [z.konto, z.seite, z.betragCent, z.kontoName])).toEqual([
      ['4964', 'soll', 5999, 'Software-Abos'],
      ['1577', 'soll', 1140, 'Abziehbare Vorsteuer nach § 13b UStG 19 %'],
      ['1787', 'haben', 1140, 'Umsatzsteuer nach § 13b UStG 19 %'],
      ['1200', 'haben', 5999, 'Bank'],
    ]);
    expect(v.sollCent).toBe(7139);
    expect(v.habenCent).toBe(7139);
    expect(port.aufrufe.map((a) => a.methode)).not.toContain('buchungErstellen');
  });

  it('buchung_vorschau meldet unausgeglichene manuelle Buchungen als Fehler', async () => {
    const r = await hole(leseTools(new FakePort()), 'buchung_vorschau').handler(
      { eingabe: { art: 'manuell', datum: '2026-03-12', text: 'x', zeilen: [{ konto: '1200', seite: 'soll', betragCent: 100, steuerschluessel: null, erzeugtDurchSteuer: false }, { konto: '4964', seite: 'haben', betragCent: 90, steuerschluessel: null, erzeugtDurchSteuer: false }] } },
      {},
    );
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('NICHT_AUSGEGLICHEN');
  });

  it('gibt PortFehler als isError mit Code zurück', async () => {
    const port = new FakePort();
    port.fehlerBei.kontenblatt = new PortFehler('NICHT_GEFUNDEN', 'Konto 9999 nicht gefunden', 404);
    const r = await hole(leseTools(port), 'kontenblatt').handler({ jahr: 2026, konto: '9999' }, {});
    expect(r.isError).toBe(true);
    expect(JSON.parse(text(r))).toEqual({ code: 'NICHT_GEFUNDEN', nachricht: 'Konto 9999 nicht gefunden' });
  });

  it('ustva reicht Jahr und Zeitraum an den Port', async () => {
    const port = new FakePort();
    await hole(leseTools(port), 'ustva').handler({ jahr: 2026, zeitraum: '03' }, {});
    await hole(leseTools(port), 'ustva').handler({ jahr: 2026 }, {});
    expect(port.aufrufe).toEqual([{ methode: 'ustva', args: [2026, '03'] }, { methode: 'ustva', args: [2026, undefined] }]);
  });

  it('buchungVorschau ist auch direkt aufrufbar', () => {
    const v = buchungVorschau(new FakePort(), { art: 'einfach', datum: '2026-03-12', text: 'Gebühr', richtung: 'ausgabe', bruttoCent: 3490, finanzkonto: '1200', gegenkonto: '4970', steuerschluessel: 'KEIN', vorlageId: null });
    expect(v.zeilen).toHaveLength(2);
  });
});
