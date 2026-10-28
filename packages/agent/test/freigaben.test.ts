import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk';
import type { Ereignis } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { FreigabeBruecke } from '../src/freigaben';
import { FakePort } from './fakePort';

const ARBEITSORDNER = 'C:/daten/agent/arbeitsordner';
const optionen = (toolUseID: string) => ({ signal: new AbortController().signal, toolUseID, requestId: `r-${toolUseID}` });

function bruecke() {
  const ereignisse: Ereignis[] = [];
  const b = new FreigabeBruecke({ melde: (e) => ereignisse.push(e), port: new FakePort(), arbeitsordner: ARBEITSORDNER });
  return { b, ereignisse };
}

describe('FreigabeBruecke', () => {
  it('Schreib-Tool: Anfrage mit Stufe und Vorschau, Freigabe gibt die Original-Eingabe zurück', async () => {
    const { b, ereignisse } = bruecke();
    const eingabe = { eingabe: { art: 'einfach', datum: '2026-03-12', text: 'Adobe', richtung: 'ausgabe', bruttoCent: 5999, finanzkonto: '1200', gegenkonto: '4964', steuerschluessel: 'RC19_EU', vorlageId: null } };
    const p = b.canUseTool('mcp__buchhaltung__buchung_erstellen', eingabe, optionen('t1'));
    const anfrage = ereignisse.find((e) => e.art === 'freigabe_anfrage');
    expect(anfrage).toMatchObject({ tool: 'buchung_erstellen', stufe: 'buchung', toolUseId: 't1' });
    if (anfrage?.art !== 'freigabe_anfrage') throw new Error();
    expect(anfrage.vorschau?.zeilen).toHaveLength(4);
    expect(b.offene()).toHaveLength(1);
    expect(b.antworte(anfrage.anfrageId, { entscheidung: 'freigeben' })).toBe(true);
    expect(await p).toEqual({ behavior: 'allow', updatedInput: eingabe });
    expect(ereignisse.at(-1)).toEqual({ art: 'freigabe_erledigt', anfrageId: anfrage.anfrageId, ergebnis: 'freigegeben' });
    expect(b.offene()).toHaveLength(0);
  });

  it('Freigabe mit geänderter Eingabe → bearbeitet; Ablehnen → deny mit Kommentar', async () => {
    const { b, ereignisse } = bruecke();
    const p1 = b.canUseTool('mcp__buchhaltung__konto_anlegen', { eingabe: { nummer: '4964', name: 'Software', typ: 'aufwand' } }, optionen('t1'));
    const a1 = ereignisse.find((e) => e.art === 'freigabe_anfrage');
    if (a1?.art !== 'freigabe_anfrage') throw new Error();
    expect(a1.stufe).toBe('normal');
    expect(a1.vorschau).toBeNull();
    b.antworte(a1.anfrageId, { entscheidung: 'freigeben', eingabe: { eingabe: { nummer: '4964', name: 'Software-Abos', typ: 'aufwand' } } });
    expect(await p1).toMatchObject({ behavior: 'allow', updatedInput: { eingabe: { name: 'Software-Abos' } } });
    expect(ereignisse.at(-1)).toMatchObject({ art: 'freigabe_erledigt', ergebnis: 'bearbeitet' });

    const p2 = b.canUseTool('mcp__buchhaltung__buchung_loeschen', { id: 7 }, optionen('t2'));
    const a2 = ereignisse.filter((e) => e.art === 'freigabe_anfrage').at(-1);
    if (a2?.art !== 'freigabe_anfrage') throw new Error();
    expect(a2.stufe).toBe('kritisch');
    b.antworte(a2.anfrageId, { entscheidung: 'ablehnen', kommentar: 'lieber stornieren' });
    expect(await p2).toEqual({ behavior: 'deny', message: 'Vom Benutzer abgelehnt: lieber stornieren' });
  });

  it('Buchung mit Vorschau-Fehler erzeugt trotzdem eine Anfrage ohne Vorschau', async () => {
    const { b, ereignisse } = bruecke();
    void b.canUseTool('mcp__buchhaltung__buchung_erstellen', { eingabe: { art: 'manuell', datum: '2026-01-01', text: 'x', zeilen: [] } }, optionen('t1'));
    const a = ereignisse.find((e) => e.art === 'freigabe_anfrage');
    expect(a).toMatchObject({ art: 'freigabe_anfrage', vorschau: null });
  });

  it('AskUserQuestion wird zur Rückfrage; Antwort liefert questions und answers', async () => {
    const { b, ereignisse } = bruecke();
    const fragen = [{ question: 'Welches Konto?', header: 'Konto', options: [{ label: '4964', description: 'Software' }, { label: '4980', description: 'Betriebsbedarf' }], multiSelect: false }];
    const p = b.canUseTool('AskUserQuestion', { questions: fragen }, optionen('t1'));
    const r = ereignisse.find((e) => e.art === 'rueckfrage');
    if (r?.art !== 'rueckfrage') throw new Error();
    expect(r.fragen).toEqual(fragen);
    b.antworte(r.anfrageId, { entscheidung: 'antworten', antworten: { 'Welches Konto?': '4964' } });
    expect(await p).toEqual({ behavior: 'allow', updatedInput: { questions: fragen, answers: { 'Welches Konto?': '4964' } } });
    expect(ereignisse.at(-1)).toMatchObject({ art: 'freigabe_erledigt', ergebnis: 'beantwortet' });
  });

  it('Read innerhalb des Arbeitsordners erlaubt, außerhalb abgelehnt (auch mit ..)', async () => {
    const { b } = bruecke();
    expect(await b.canUseTool('Read', { file_path: `${ARBEITSORDNER}/1/4.pdf` }, optionen('t1'))).toEqual({ behavior: 'allow', updatedInput: { file_path: `${ARBEITSORDNER}/1/4.pdf` } });
    expect((await b.canUseTool('Read', { file_path: 'C:/Users/beispiel/.ssh/id_rsa' }, optionen('t2'))).behavior).toBe('deny');
    expect((await b.canUseTool('Read', { file_path: `${ARBEITSORDNER}/../buchhaltung.sqlite` }, optionen('t3'))).behavior).toBe('deny');
  });

  it('Read im Arbeitsordner wird ohne Freigabekarte erlaubt (kein Ereignis, nichts offen)', async () => {
    // Read steht nicht mehr in allowedTools und erreicht deshalb canUseTool; das darf keine Karte erzeugen.
    const { b, ereignisse } = bruecke();
    const r = await b.canUseTool('Read', { file_path: `${ARBEITSORDNER}/3/rechnung.pdf` }, optionen('t1'));
    expect(r.behavior).toBe('allow');
    expect(ereignisse).toEqual([]);
    expect(b.offene()).toHaveLength(0);
    expect((await b.canUseTool('Read', { file_path: 'C:/daten/geheim.txt' }, optionen('t2'))).behavior).toBe('deny');
    expect(ereignisse).toEqual([]);
  });

  it('unbekannte Tools werden abgelehnt, unbekannte Anfrage-IDs liefern false', async () => {
    const { b } = bruecke();
    expect((await b.canUseTool('Bash', { command: 'rm -rf /' }, optionen('t1'))).behavior).toBe('deny');
    expect(b.antworte('gibt-es-nicht', { entscheidung: 'freigeben' })).toBe(false);
  });

  it('verfallenLassen beendet offene Anfragen mit deny und meldet verfallen', async () => {
    const { b, ereignisse } = bruecke();
    const p = b.canUseTool('mcp__buchhaltung__konto_anlegen', { eingabe: {} }, optionen('t1'));
    b.verfallenLassen();
    expect((await p).behavior).toBe('deny');
    expect(ereignisse.at(-1)).toMatchObject({ art: 'freigabe_erledigt', ergebnis: 'verfallen' });
    expect(b.offene()).toHaveLength(0);
  });

  it('Abbruch über das Signal des SDK räumt die Anfrage ab', async () => {
    const { b, ereignisse } = bruecke();
    const ac = new AbortController();
    const p = b.canUseTool('mcp__buchhaltung__konto_anlegen', { eingabe: {} }, { ...optionen('t1'), signal: ac.signal });
    ac.abort();
    expect((await p).behavior).toBe('deny');
    expect(ereignisse.at(-1)).toMatchObject({ art: 'freigabe_erledigt', ergebnis: 'verfallen' });
  });

  it('canUseTool ist als SDK-Callback zuweisbar', () => {
    const { b } = bruecke();
    const sdkCallback: CanUseTool = b.canUseTool;
    expect(typeof sdkCallback).toBe('function');
  });

  // Ergänzungen über den Brief hinaus (Sicherheits- und Randfälle)
  it('Prototyp-Namen und fremde MCP-Server sind keine Schreib-Tools und werden abgelehnt', async () => {
    const { b, ereignisse } = bruecke();
    for (const name of ['mcp__buchhaltung__toString', 'mcp__buchhaltung__constructor', 'mcp__buchhaltung__saldenliste', 'mcp__fremd__buchung_loeschen']) {
      expect((await b.canUseTool(name, {}, optionen('t1'))).behavior).toBe('deny');
    }
    expect(ereignisse).toHaveLength(0);
  });

  it('Read: fehlender Pfad, der Ordner selbst und Geschwisterordner mit gleichem Präfix werden abgelehnt', async () => {
    const { b } = bruecke();
    expect((await b.canUseTool('Read', {}, optionen('t1'))).behavior).toBe('deny');
    expect((await b.canUseTool('Read', { file_path: ARBEITSORDNER }, optionen('t2'))).behavior).toBe('deny');
    expect((await b.canUseTool('Read', { file_path: `${ARBEITSORDNER}-geheim/x.pdf` }, optionen('t3'))).behavior).toBe('deny');
    expect((await b.canUseTool('Read', { file_path: `${ARBEITSORDNER}/1/..hidden.pdf` }, optionen('t4'))).behavior).toBe('allow');
  });

  it('bereits abgebrochenes Signal: sofort deny, keine Anfrage offen', async () => {
    const { b, ereignisse } = bruecke();
    const ac = new AbortController();
    ac.abort();
    const r = await b.canUseTool('mcp__buchhaltung__konto_anlegen', { eingabe: {} }, { ...optionen('t1'), signal: ac.signal });
    expect(r.behavior).toBe('deny');
    expect(ereignisse).toHaveLength(0);
    expect(b.offene()).toHaveLength(0);
  });

  it('Antwortart muss zur Anfrage passen: freigeben auf Rückfrage und antworten auf Freigabe sind wirkungslos', () => {
    const { b, ereignisse } = bruecke();
    const frage = { question: 'Welches?', header: 'K', options: [{ label: 'a', description: 'a' }, { label: 'b', description: 'b' }], multiSelect: false };
    void b.canUseTool('AskUserQuestion', { questions: [frage] }, optionen('t1'));
    void b.canUseTool('mcp__buchhaltung__konto_anlegen', { eingabe: {} }, optionen('t2'));
    const [r, a] = b.offene();
    expect(b.antworte(r!.anfrageId, { entscheidung: 'freigeben' })).toBe(false);
    expect(b.antworte(a!.anfrageId, { entscheidung: 'antworten', antworten: {} })).toBe(false);
    expect(b.offene()).toHaveLength(2);
    expect(ereignisse.filter((e) => e.art === 'freigabe_erledigt')).toHaveLength(0);
  });

  it('AskUserQuestion: SDK-Felder wie preview werden verworfen, fehlendes multiSelect wird false, ungültige Eingabe wird abgelehnt', async () => {
    const { b, ereignisse } = bruecke();
    const roh = [{ question: 'Welches?', header: 'K', options: [{ label: 'a', description: 'a', preview: 'x' }, { label: 'b', description: 'b' }] }];
    const p = b.canUseTool('AskUserQuestion', { questions: roh }, optionen('t1'));
    const r = ereignisse.find((e) => e.art === 'rueckfrage');
    if (r?.art !== 'rueckfrage') throw new Error();
    expect(r.fragen).toEqual([{ question: 'Welches?', header: 'K', options: [{ label: 'a', description: 'a' }, { label: 'b', description: 'b' }], multiSelect: false }]);
    b.antworte(r.anfrageId, { entscheidung: 'antworten', antworten: { 'Welches?': 'a' } });
    expect(await p).toEqual({ behavior: 'allow', updatedInput: { questions: roh, answers: { 'Welches?': 'a' } } });

    const anzahl = ereignisse.length;
    expect((await b.canUseTool('AskUserQuestion', { questions: 'kaputt' }, optionen('t2'))).behavior).toBe('deny');
    expect(ereignisse).toHaveLength(anzahl);
  });
});
