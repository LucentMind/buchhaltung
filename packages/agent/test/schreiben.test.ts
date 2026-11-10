import { describe, expect, it } from 'vitest';
import { PortFehler } from '../src/port';
import { projektTools } from '../src/werkzeuge/projekte';
import { rechnungsTools } from '../src/werkzeuge/rechnungen';
import { schreibTools } from '../src/werkzeuge/schreiben';
import { ALLOWED_TOOLS, erstelleWerkzeugServer } from '../src/werkzeuge/server';
import { LESE_TOOLS, SCHREIB_TOOLS } from '../src/werkzeuge/stufen';
import { FakePort } from './fakePort';

// Die Elemente von schreibTools() haben je eigene Eingabetypen; im Test wird untypisiert aufgerufen.
interface Ergebnis {
  content: { type: string; text?: string }[];
  isError?: boolean;
}
interface Tool {
  name: string;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
  handler: (args: any, extra: unknown) => Promise<Ergebnis>; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const hole = (tools: Tool[], name: string) => {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Error(`Tool ${name} fehlt`);
  return t;
};
const text = (r: Ergebnis) => r.content.map((c) => c.text ?? '').join('');
const annot = (t: Tool) => t.annotations;

describe('schreibende Tools', () => {
  it('definiert genau die SCHREIB_TOOLS, alle destructive, keine readOnly', () => {
    const port = new FakePort();
    const tools = [...(schreibTools(port) as Tool[]), ...(rechnungsTools(port) as Tool[]).filter((t) => !t.annotations?.readOnlyHint), ...(projektTools(port) as Tool[]).filter((t) => !t.annotations?.readOnlyHint)];
    expect(tools.map((t) => t.name).sort()).toEqual([...SCHREIB_TOOLS].sort());
    for (const t of tools) {
      expect(annot(t)?.destructiveHint).toBe(true);
      expect(annot(t)?.readOnlyHint).toBeFalsy();
    }
  });

  it('buchung_erstellen reicht die Eingabe an den Port und liefert die Buchung', async () => {
    const port = new FakePort();
    const eingabe = { art: 'einfach', datum: '2026-03-12', text: 'Adobe', richtung: 'ausgabe', bruttoCent: 5999, finanzkonto: '1200', gegenkonto: '4964', steuerschluessel: 'RC19_EU', vorlageId: null };
    const r = await hole(schreibTools(port) as Tool[], 'buchung_erstellen').handler({ eingabe }, {});
    expect(port.aufrufe[0]?.methode).toBe('buchungErstellen');
    expect(JSON.parse(text(r)).id).toBe(7);
  });

  it('buchung_stornieren ohne Datum, buchung_loeschen liefert Bestätigung', async () => {
    const port = new FakePort();
    const tools = schreibTools(port) as Tool[];
    await hole(tools, 'buchung_stornieren').handler({ id: 7 }, {});
    expect(port.aufrufe[0]).toEqual({ methode: 'buchungStornieren', args: [7, undefined] });
    const r = await hole(tools, 'buchung_loeschen').handler({ id: 7 }, {});
    expect(JSON.parse(text(r))).toEqual({ geloescht: 7 });
  });

  it('frist_erledigt übersetzt erledigt=true in ein Datum', async () => {
    const port = new FakePort();
    await hole(schreibTools(port) as Tool[], 'frist_erledigt').handler({ jahr: 2025, art: 'ust', erledigt: true, erledigtAm: '2026-07-31', notiz: '' }, {});
    expect(port.aufrufe[0]).toEqual({ methode: 'fristErledigt', args: [2025, 'ust', '2026-07-31', ''] });
    await hole(schreibTools(port) as Tool[], 'frist_erledigt').handler({ jahr: 2025, art: 'ust', erledigt: false, notiz: '' }, {});
    expect(port.aufrufe[1]?.args[2]).toBeNull();
  });

  it('frist_erledigt ohne Datum nimmt heute laut Port (Kalendertag der Anwendung, nicht UTC)', async () => {
    const port = new FakePort();
    port.heuteWert = '2026-10-29';
    await hole(schreibTools(port) as Tool[], 'frist_erledigt').handler({ jahr: 2025, art: 'ust', erledigt: true, notiz: '' }, {});
    expect(port.aufrufe.at(-1)).toEqual({ methode: 'fristErledigt', args: [2025, 'ust', '2026-10-29', ''] });
  });

  it('rueckstellung_setzen trennt das Jahr von den Beträgen', async () => {
    const port = new FakePort();
    await hole(schreibTools(port) as Tool[], 'rueckstellung_setzen').handler({ jahr: 2025, kstCent: 100, solzCent: 5, gewstCent: 200 }, {});
    expect(port.aufrufe[0]).toEqual({ methode: 'rueckstellungSetzen', args: [2025, { kstCent: 100, solzCent: 5, gewstCent: 200 }] });
  });

  it('Jahressperre kommt als isError mit Code JAHR_GESPERRT an', async () => {
    const port = new FakePort();
    port.fehlerBei.buchungErstellen = new PortFehler('JAHR_GESPERRT', 'Geschäftsjahr 2024 ist abgeschlossen', 423, { jahr: 2024 });
    const r = await hole(schreibTools(port) as Tool[], 'buchung_erstellen').handler({ eingabe: { art: 'manuell', datum: '2024-01-01', text: 'x', zeilen: [] } }, {});
    expect(r.isError).toBe(true);
    expect(JSON.parse(text(r)).code).toBe('JAHR_GESPERRT');
  });
});

describe('Werkzeugserver', () => {
  it('heißt buchhaltung, markiert alle Schreib-Tools always_ask und kennt 54 Tools', () => {
    const server = erstelleWerkzeugServer(new FakePort());
    expect(server.type).toBe('sdk');
    expect(server.name).toBe('buchhaltung');
    expect(server.tools?.map((t) => t.name).sort()).toEqual([...SCHREIB_TOOLS].sort());
    for (const t of server.tools ?? []) expect(t.permission_policy).toBe('always_ask');
    expect(ALLOWED_TOOLS).toEqual(LESE_TOOLS.map((t) => `mcp__buchhaltung__${t}`));
    expect(LESE_TOOLS.length + SCHREIB_TOOLS.length).toBe(54);
  });

  it('allowedTools enthält nur lesende Tools: kein Schreib-Tool, kein Platzhalter, kein bloßes Read', () => {
    expect(ALLOWED_TOOLS).toHaveLength(LESE_TOOLS.length);
    for (const name of ALLOWED_TOOLS) {
      expect(name).not.toContain('*');
      expect(name).toMatch(/^mcp__buchhaltung__[a-z_]+$/);
      expect(LESE_TOOLS).toContain(name.slice('mcp__buchhaltung__'.length));
    }
    for (const s of SCHREIB_TOOLS) expect(ALLOWED_TOOLS).not.toContain(`mcp__buchhaltung__${s}`);
    expect(ALLOWED_TOOLS).not.toContain('Read');
    expect(ALLOWED_TOOLS).not.toContain('AskUserQuestion');
  });
});
