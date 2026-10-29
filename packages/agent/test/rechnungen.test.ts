import { KundeEingabeSchema, RechnungEntwurfSchema } from '@buchhaltung/shared';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { FreigabeBruecke } from '../src/freigaben';
import { PortFehler } from '../src/port';
import { systemPrompt } from '../src/prompt';
import { EntwurfAendernZ, EntwurfAnlegenZ, KundeAnlegenZ, rechnungsTools } from '../src/werkzeuge/rechnungen';
import { ALLOWED_TOOLS, erstelleWerkzeugServer } from '../src/werkzeuge/server';
import { LESE_TOOLS, SCHREIB_TOOLS, STUFEN } from '../src/werkzeuge/stufen';
import { FakePort } from './fakePort';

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

const LESEN = ['rechnungen_liste', 'rechnung_lesen', 'offene_posten', 'kunden_liste', 'artikel_liste'];
const SCHREIBEN = ['rechnung_entwurf_anlegen', 'rechnung_entwurf_aendern', 'kunde_anlegen'];

const POSITION = { text: 'Beratung', mengeMilli: 1000, preisCent: 100_000, steuersatz: 19, erloeskonto: '8400' };
const ENTWURF = { kundeId: 1, rechnungsdatum: '2026-11-02', leistungVon: '2026-10-01', preisart: 'netto', positionen: [POSITION] };

describe('Rechnungs-Werkzeuge', () => {
  it('registriert die acht Werkzeuge mit passenden Hinweisen, ohne Festschreiben, Zahlung, Storno oder Mahnung', () => {
    const tools = rechnungsTools(new FakePort()) as Tool[];
    expect(tools.map((t) => t.name).sort()).toEqual([...LESEN, ...SCHREIBEN].sort());
    for (const t of tools) {
      const lesend = LESEN.includes(t.name);
      expect(t.annotations?.readOnlyHint).toBe(lesend);
      expect(t.annotations?.destructiveHint).toBe(!lesend);
    }
    expect(tools.map((t) => t.name).join(' ')).not.toMatch(/festschreib|zahlung|storno|mahn/);
  });

  it('Lesewerkzeuge stehen in LESE_TOOLS und allowedTools, Schreibwerkzeuge in STUFEN mit normal', () => {
    for (const n of LESEN) {
      expect(LESE_TOOLS).toContain(n);
      expect(ALLOWED_TOOLS).toContain(`mcp__buchhaltung__${n}`);
    }
    for (const n of SCHREIBEN) {
      expect(STUFEN[n as keyof typeof STUFEN]).toBe('normal');
      expect(SCHREIB_TOOLS).toContain(n);
      expect(ALLOWED_TOOLS).not.toContain(`mcp__buchhaltung__${n}`);
    }
    const server = erstelleWerkzeugServer(new FakePort());
    for (const n of SCHREIBEN) expect(server.tools?.find((t) => t.name === n)?.permission_policy).toBe('always_ask');
  });

  it('Lesewerkzeuge reichen Filter an den Port', async () => {
    const port = new FakePort();
    const tools = rechnungsTools(port) as Tool[];
    await hole(tools, 'rechnungen_liste').handler({ status: 'offen', kundeId: 3 }, {});
    await hole(tools, 'rechnung_lesen').handler({ id: 5 }, {});
    await hole(tools, 'offene_posten').handler({ stichtag: '2026-10-31' }, {});
    await hole(tools, 'offene_posten').handler({}, {});
    await hole(tools, 'kunden_liste').handler({}, {});
    await hole(tools, 'artikel_liste').handler({}, {});
    expect(port.aufrufe).toEqual([
      { methode: 'rechnungen', args: [{ status: 'offen', kundeId: 3 }] },
      { methode: 'rechnung', args: [5] },
      { methode: 'offenePosten', args: ['2026-10-31'] },
      { methode: 'offenePosten', args: [undefined] },
      { methode: 'kunden', args: [] },
      { methode: 'artikel', args: [] },
    ]);
  });

  it('Schreibwerkzeuge reichen Entwurf und Kunde an den Port', async () => {
    const port = new FakePort();
    const tools = rechnungsTools(port) as Tool[];
    const r = await hole(tools, 'rechnung_entwurf_anlegen').handler({ eingabe: ENTWURF }, {});
    expect(r.isError).toBeFalsy();
    expect(port.aufrufe[0]).toMatchObject({ methode: 'rechnungEntwurfAnlegen', args: [{ kundeId: 1, preisart: 'netto' }] });
    await hole(tools, 'rechnung_entwurf_aendern').handler({ id: 9, eingabe: ENTWURF }, {});
    expect(port.aufrufe[1]).toMatchObject({ methode: 'rechnungEntwurfAendern', args: [9, { kundeId: 1 }] });
    await hole(tools, 'kunde_anlegen').handler({ eingabe: { typ: 'unternehmen', name: 'Kundenfirma GmbH' } }, {});
    expect(port.aufrufe[2]).toMatchObject({ methode: 'kundeAnlegen', args: [{ typ: 'unternehmen', name: 'Kundenfirma GmbH' }] });
  });

  it('minimale Werkzeugeingaben passen durch das Werkzeugschema und die shared-Schemas', () => {
    const minimal = { kundeId: 1, rechnungsdatum: '2026-11-02', leistungVon: '2026-10-01', preisart: 'netto', positionen: [{ text: 'Beratung', mengeMilli: 1000, preisCent: 100_000, steuersatz: 19, erloeskonto: '8400' }] };
    const tool = z.object(EntwurfAnlegenZ).parse({ eingabe: minimal });
    const entwurf = RechnungEntwurfSchema.parse(tool.eingabe);
    expect(entwurf).toMatchObject({ betreff: '', leistungBis: null, format: null, kopftext: '', fusstext: null, positionen: [{ einheit: 'C62', befreiungsgrund: '', artikelId: null }] });
    const kunde = z.object(KundeAnlegenZ).parse({ eingabe: { typ: 'unternehmen', name: 'Kundenfirma GmbH' } });
    expect(KundeEingabeSchema.safeParse(kunde.eingabe).success).toBe(true);
  });

  it('rechnung_entwurf_aendern füllt weggelassene Felder nicht auf', () => {
    const geaendert = z.object(EntwurfAendernZ).parse({ id: 1, eingabe: { betreff: 'Neu' } });
    expect(geaendert.eingabe).toEqual({ betreff: 'Neu' });
  });

  it('Portfehler werden zum Fehlerergebnis', async () => {
    const port = new FakePort();
    port.fehlerBei.rechnung = new PortFehler('NICHT_GEFUNDEN', 'Rechnung 99 nicht gefunden', 404);
    const r = await hole(rechnungsTools(port) as Tool[], 'rechnung_lesen').handler({ id: 99 }, {});
    expect(r.isError).toBe(true);
    expect(r.content[0]?.text).toContain('NICHT_GEFUNDEN');
  });

  it('die Freigabekarte für Entwürfe hat keine Buchungsvorschau', () => {
    const melde: { art: string; vorschau?: unknown; stufe?: string }[] = [];
    const b = new FreigabeBruecke({ melde: (e) => melde.push(e as never), port: new FakePort(), arbeitsordner: 'C:/x' });
    void b.canUseTool('mcp__buchhaltung__rechnung_entwurf_anlegen', { eingabe: ENTWURF }, { signal: new AbortController().signal, toolUseID: 't1' } as never);
    expect(melde[0]).toMatchObject({ art: 'freigabe_anfrage', stufe: 'normal', vorschau: null });
    b.verfallenLassen();
  });

  it('der System-Prompt grenzt Rechnungen ab', () => {
    expect(systemPrompt('Muster GmbH')).toContain('festschreiben, Zahlungen, Storno und Mahnungen macht der Benutzer selbst');
  });
});
