import { FEHLER_SDK, FEHLER_SITZUNG_BEENDET } from '@buchhaltung/agent';
import { FEHLER_ANMELDUNG_FEHLT, type NummeriertesEreignis } from '@buchhaltung/shared';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentSpeicher } from '../src/agent/speicher';
import { Unterhaltungen } from '../src/agent/unterhaltungen';
import { buildApp, type Dienste } from '../src/app';
import { leseAgentEinstellungen, schreibeAgentEinstellungen } from '../src/dienste/agentEinstellungen';
import { fakeFabrik } from './agentFakeLaufzeit';
import { testDb } from './helfer';

const PDF = Buffer.from('%PDF-1.4 testdatei');
const kontext = { jahr: 2026, seite: '/buchen' };
const NULL_TOKENS = { eingabe: 0, ausgabe: 0, cacheLesen: 0, cacheSchreiben: 0 };
const runde = (gesamt: number) => ({ art: 'runde_ende' as const, kostenUsd: gesamt, kostenGesamtUsd: gesamt, tokens: NULL_TOKENS, dauerMs: 1, subtype: 'success' });

function aufbau() {
  const db = testDb();
  const datenOrdner = mkdtempSync(join(tmpdir(), 'agent-unterhaltungen-'));
  const app = buildApp({ db, datenOrdner, jetzt: () => Date.UTC(2026, 9, 28, 10) });
  const dienste = (app as unknown as { dienste: Dienste }).dienste;
  const { fabrik, instanzen } = fakeFabrik();
  const speicher = new AgentSpeicher(db);
  const u = new Unterhaltungen(db, dienste, speicher, fabrik, join(datenOrdner, 'agent', 'arbeitsordner'));
  return { db, u, instanzen, speicher, datenOrdner };
}

afterEach(() => { vi.useRealTimers(); });

describe('Unterhaltungen', () => {
  it('startet die Laufzeit beim ersten Senden mit Port, Arbeitsordner und Kontextzeile', () => {
    const { u, instanzen, datenOrdner } = aufbau();
    const un = u.anlegen();
    expect(un.modell).toBe('claude-opus-5-5');
    u.sende(un.id, { text: 'Hallo', anhangIds: [], kontext });
    expect(instanzen).toHaveLength(1);
    const lz = instanzen[0]!;
    expect(lz.opt).toMatchObject({ unterhaltungId: un.id, modell: 'claude-opus-5-5', budgetUsd: 5, sdkSessionId: null, arbeitsordner: join(datenOrdner, 'agent', 'arbeitsordner') });
    expect(existsSync(lz.opt.arbeitsordner)).toBe(true);
    expect(lz.gesendet[0]).toMatchObject({ text: 'Hallo', kontext: { heute: '2026-10-28', kontext, jahrStatus: 'offen', anhaenge: [] } });
    expect(u.hole(un.id).nachrichten.map((n) => n.art)).toEqual(['nutzer']);
    expect(u.hole(un.id).unterhaltung.titel).toBe('Hallo');
    u.sende(un.id, { text: 'Noch was', anhangIds: [], kontext });
    expect(instanzen).toHaveLength(1);
  });

  it('nummeriert Ereignisse, verteilt sie an Abonnenten und spielt sie ab Last-Event-ID nach', () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'Hallo', anhangIds: [], kontext });
    const lz = instanzen[0]!;
    const empfangen: NummeriertesEreignis[] = [];
    const ab = u.abonniere(un.id, 0, (e) => empfangen.push(e));
    lz.melde({ art: 'status', status: 'denkt' });
    lz.melde({ art: 'text_delta', nachrichtId: 'n1', text: 'Hal' });
    lz.melde({ art: 'nachricht', nachrichtId: 'n1', text: 'Hallo zurück' });
    expect(empfangen.map((e) => e.nr)).toEqual([1, 2, 3]);
    expect(empfangen[2]).toMatchObject({ art: 'nachricht', unterhaltungId: un.id });
    ab();
    lz.melde({ art: 'status', status: 'bereit' });
    const spaeter: NummeriertesEreignis[] = [];
    u.abonniere(un.id, 2, (e) => spaeter.push(e));
    expect(spaeter.map((e) => e.nr)).toEqual([3, 4]);
    expect(u.hole(un.id).nachrichten.map((n) => n.art)).toEqual(['nutzer', 'assistent']);
  });

  it('persistiert Werkzeug, Freigabe (mit Aktualisierung), Rückfrage, Runde und init', () => {
    const { u, instanzen, speicher } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'Buche Adobe', anhangIds: [], kontext });
    const lz = instanzen[0]!;
    lz.melde({ art: 'init', sdkSessionId: 'sdk-9', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' });
    lz.melde({ art: 'werkzeug_start', toolUseId: 't1', tool: 'saldenliste', eingabe: { jahr: 2026 } });
    lz.melde({ art: 'werkzeug_ende', toolUseId: 't1', ok: true, ergebnisKurz: '[]', dauerMs: 5 });
    lz.melde({ art: 'freigabe_anfrage', anfrageId: 'a1', toolUseId: 't2', tool: 'konto_anlegen', stufe: 'normal', eingabe: { eingabe: {} }, vorschau: null });
    lz.melde({ art: 'freigabe_erledigt', anfrageId: 'a1', ergebnis: 'freigegeben' });
    lz.melde({ art: 'rueckfrage', anfrageId: 'a2', toolUseId: 't3', fragen: [] });
    lz.melde({ art: 'runde_ende', kostenUsd: 0.04, kostenGesamtUsd: 0.04, tokens: { eingabe: 1, ausgabe: 1, cacheLesen: 0, cacheSchreiben: 0 }, dauerMs: 10, subtype: 'success' });
    lz.melde({ art: 'runde_ende', kostenUsd: 0.1, kostenGesamtUsd: 0.1, tokens: { eingabe: 1, ausgabe: 1, cacheLesen: 0, cacheSchreiben: 0 }, dauerMs: 10, subtype: 'success' });
    const { unterhaltung, nachrichten } = u.hole(un.id);
    expect(unterhaltung).toMatchObject({ sdkSessionId: 'sdk-9', anmeldequelle: 'claude_login', kostenUsd: 0.1 });
    expect(nachrichten.map((n) => n.art)).toEqual(['nutzer', 'werkzeug', 'freigabe', 'rueckfrage', 'runde', 'runde']);
    expect(nachrichten[1]?.inhalt).toMatchObject({ toolUseId: 't1', tool: 'saldenliste', ok: true, dauerMs: 5 });
    expect(nachrichten[2]?.inhalt).toMatchObject({ anfrageId: 'a1', ergebnis: 'freigegeben' });
    expect(speicher.unterhaltung(un.id).kostenUsd).toBeCloseTo(0.1);
  });

  it('rechnet Kosten über einen Neustart der Laufzeit kumuliert weiter', () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    instanzen[0]!.melde({ art: 'runde_ende', kostenUsd: 0.2, kostenGesamtUsd: 0.2, tokens: { eingabe: 0, ausgabe: 0, cacheLesen: 0, cacheSchreiben: 0 }, dauerMs: 1, subtype: 'success' });
    instanzen[0]!.melde({ art: 'fehler', code: 'SDK', text: 'weg' });
    instanzen[0]!.laeuft = false;
    u.sende(un.id, { text: 'b', anhangIds: [], kontext });
    expect(instanzen).toHaveLength(2);
    expect(instanzen[0]!.beendet).toBe(true);
    // Budget gilt je Unterhaltung: die zweite Laufzeit bekommt nur den Rest.
    expect(instanzen[1]!.opt.budgetUsd).toBeCloseTo(4.8);
    instanzen[1]!.melde({ art: 'runde_ende', kostenUsd: 0.05, kostenGesamtUsd: 0.05, tokens: { eingabe: 0, ausgabe: 0, cacheLesen: 0, cacheSchreiben: 0 }, dauerMs: 1, subtype: 'success' });
    expect(u.hole(un.id).unterhaltung.kostenUsd).toBeCloseTo(0.25);
  });

  it('Rundenzeile und runde_ende zeigen je Runde nur die Differenz, kostenGesamtUsd die Unterhaltung', () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    const empfangen: NummeriertesEreignis[] = [];
    u.abonniere(un.id, 0, (e) => empfangen.push(e));
    const lz = instanzen[0]!;
    lz.melde(runde(0.04));
    lz.melde(runde(0.1));
    const runden = () => u.hole(un.id).nachrichten.filter((n) => n.art === 'runde').map((n) => (n.inhalt as { kostenUsd: number }).kostenUsd);
    expect(runden()[0]).toBeCloseTo(0.04);
    expect(runden()[1]).toBeCloseTo(0.06);
    const ende = empfangen.filter((e) => e.art === 'runde_ende') as Extract<NummeriertesEreignis, { art: 'runde_ende' }>[];
    expect(ende.map((e) => e.kostenUsd)).toEqual([expect.closeTo(0.04), expect.closeTo(0.06)]);
    expect(ende.map((e) => e.kostenGesamtUsd)).toEqual([expect.closeTo(0.04), expect.closeTo(0.1)]);
    expect(u.hole(un.id).unterhaltung.kostenUsd).toBeCloseTo(0.1);
  });

  it('Folgerunden im selben query(): Differenz zum vorigen SDK-Stand; genullte Ergebnisse zählen nicht und senken nichts', () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    const lz = instanzen[0]!;
    lz.melde({ art: 'init', sdkSessionId: 'sdk-1', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' });
    lz.melde(runde(0.1));
    lz.melde(runde(0));
    lz.melde(runde(0.15));
    const runden = u.hole(un.id).nachrichten.filter((n) => n.art === 'runde').map((n) => (n.inhalt as { kostenUsd: number }).kostenUsd);
    expect(runden).toEqual([expect.closeTo(0.1), 0, expect.closeTo(0.05)]);
    expect(u.hole(un.id).unterhaltung.kostenUsd).toBeCloseTo(0.15);
  });

  it('resume nach Serverneustart ohne cost-state: total_cost_usd beginnt bei 0, jede Runde zählt ab dem gespeicherten Stand', () => {
    const { u, instanzen, speicher } = aufbau();
    const un = u.anlegen();
    speicher.unterhaltungAendern(un.id, { sdkSessionId: 'sdk-1', kostenUsd: 0.2 });
    u.sende(un.id, { text: 'weiter', anhangIds: [], kontext });
    const empfangen: NummeriertesEreignis[] = [];
    u.abonniere(un.id, 0, (e) => empfangen.push(e));
    const lz = instanzen[0]!;
    expect(lz.opt).toMatchObject({ sdkSessionId: 'sdk-1' });
    // maxBudgetUsd zählt nur die Ausgaben dieses query(): genau der Rest.
    expect(lz.opt.budgetUsd).toBeCloseTo(4.8);
    lz.melde({ art: 'init', sdkSessionId: 'sdk-1', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' });
    lz.melde(runde(0.05));
    lz.melde(runde(0.12));
    const ende = empfangen.filter((e) => e.art === 'runde_ende') as Extract<NummeriertesEreignis, { art: 'runde_ende' }>[];
    expect(ende.map((e) => e.kostenUsd)).toEqual([expect.closeTo(0.05), expect.closeTo(0.07)]);
    expect(ende.map((e) => e.kostenGesamtUsd)).toEqual([expect.closeTo(0.25), expect.closeTo(0.32)]);
    expect(u.hole(un.id).unterhaltung.kostenUsd).toBeCloseTo(0.32);
  });

  it('resume nach geordnetem Ende: total_cost_usd beginnt beim Stand aus dem Transkript, der nicht doppelt zählt', () => {
    const { u, instanzen, speicher } = aufbau();
    const un = u.anlegen();
    speicher.unterhaltungAendern(un.id, { sdkSessionId: 'sdk-1', kostenUsd: 0.3 });
    u.sende(un.id, { text: 'weiter', anhangIds: [], kontext });
    const lz = instanzen[0]!;
    lz.kostenBasisUsd = 0.3;
    lz.melde({ art: 'init', sdkSessionId: 'sdk-1', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' });
    lz.melde(runde(0.35));
    lz.melde(runde(0.4));
    lz.melde(runde(0));
    const runden = u.hole(un.id).nachrichten.filter((n) => n.art === 'runde').map((n) => (n.inhalt as { kostenUsd: number }).kostenUsd);
    expect(runden).toEqual([expect.closeTo(0.05), expect.closeTo(0.05), 0]);
    expect(u.hole(un.id).unterhaltung.kostenUsd).toBeCloseTo(0.4);
  });

  it('resume mit älterem cost-state (späterer Prozess abgebrochen): zählt ab diesem Stand', () => {
    const { u, instanzen, speicher } = aufbau();
    const un = u.anlegen();
    speicher.unterhaltungAendern(un.id, { sdkSessionId: 'sdk-1', kostenUsd: 0.3 });
    u.sende(un.id, { text: 'weiter', anhangIds: [], kontext });
    const lz = instanzen[0]!;
    lz.kostenBasisUsd = 0.1;
    lz.melde({ art: 'init', sdkSessionId: 'sdk-1', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' });
    lz.melde(runde(0.15));
    expect(u.hole(un.id).unterhaltung.kostenUsd).toBeCloseTo(0.35);
  });

  it('ein genulltes Ergebnis vor dem init eines resume legt den Stand nicht fest', () => {
    const { u, instanzen, speicher } = aufbau();
    const un = u.anlegen();
    speicher.unterhaltungAendern(un.id, { sdkSessionId: 'sdk-1', kostenUsd: 0.3 });
    u.sende(un.id, { text: 'weiter', anhangIds: [], kontext });
    const lz = instanzen[0]!;
    lz.kostenBasisUsd = 0.3;
    lz.melde(runde(0));
    lz.melde({ art: 'init', sdkSessionId: 'sdk-1', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' });
    lz.melde(runde(0.35));
    expect(u.hole(un.id).unterhaltung.kostenUsd).toBeCloseTo(0.35);
  });

  it('meldet das SDK beim ersten Ergebnis weniger als den gelesenen Stand, zählt es ab 0', () => {
    const { u, instanzen, speicher } = aufbau();
    const un = u.anlegen();
    speicher.unterhaltungAendern(un.id, { sdkSessionId: 'sdk-1', kostenUsd: 0.3 });
    u.sende(un.id, { text: 'weiter', anhangIds: [], kontext });
    const lz = instanzen[0]!;
    lz.kostenBasisUsd = 0.3;
    lz.melde({ art: 'init', sdkSessionId: 'sdk-1', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' });
    lz.melde(runde(0.05));
    lz.melde(runde(0.08));
    const runden = u.hole(un.id).nachrichten.filter((n) => n.art === 'runde').map((n) => (n.inhalt as { kostenUsd: number }).kostenUsd);
    expect(runden).toEqual([expect.closeTo(0.05), expect.closeTo(0.03)]);
    expect(u.hole(un.id).unterhaltung.kostenUsd).toBeCloseTo(0.38);
  });

  it('beginnt das SDK statt der gespeicherten eine neue Sitzung, gilt der gelesene Stand nicht', () => {
    const { u, instanzen, speicher } = aufbau();
    const un = u.anlegen();
    speicher.unterhaltungAendern(un.id, { sdkSessionId: 'sdk-alt', kostenUsd: 0.3 });
    u.sende(un.id, { text: 'weiter', anhangIds: [], kontext });
    const lz = instanzen[0]!;
    lz.kostenBasisUsd = 0.3;
    lz.melde({ art: 'init', sdkSessionId: 'sdk-neu', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' });
    lz.melde(runde(0.1));
    lz.melde(runde(0.15));
    expect(u.hole(un.id).unterhaltung).toMatchObject({ sdkSessionId: 'sdk-neu' });
    expect(u.hole(un.id).unterhaltung.kostenUsd).toBeCloseTo(0.45);
    lz.melde(runde(0));
    expect(u.hole(un.id).unterhaltung.kostenUsd).toBeCloseTo(0.45);
  });

  it('abgelehnte Anmeldung setzt die Anmeldequelle auf fehlt, ein späteres init wieder zurück', () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    const lz = instanzen[0]!;
    lz.melde({ art: 'init', sdkSessionId: 's', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' });
    lz.melde({ art: 'fehler', code: FEHLER_ANMELDUNG_FEHLT, text: 'Anmeldung fehlt' });
    expect(u.status().anmeldequelle).toBe('fehlt');
    expect(u.hole(un.id).unterhaltung.anmeldequelle).toBe('fehlt');
    lz.melde({ art: 'init', sdkSessionId: 's', anmeldequelle: 'api_key', modell: 'claude-opus-5-5' });
    expect(u.status().anmeldequelle).toBe('api_key');
  });

  it('endet eine mit resume gestartete Laufzeit vor dem init, startet das nächste Senden ohne resume', () => {
    for (const code of [FEHLER_SDK, FEHLER_SITZUNG_BEENDET]) {
      const { u, instanzen, speicher } = aufbau();
      const un = u.anlegen();
      speicher.unterhaltungAendern(un.id, { sdkSessionId: 'sdk-weg' });
      u.sende(un.id, { text: 'erste', anhangIds: [], kontext });
      expect(instanzen[0]!.opt.sdkSessionId).toBe('sdk-weg');
      instanzen[0]!.melde({ art: 'fehler', code, text: 'No conversation found' });
      instanzen[0]!.laeuft = false;
      expect(speicher.unterhaltung(un.id).sdkSessionId).toBeNull();
      u.sende(un.id, { text: 'zweite', anhangIds: [], kontext });
      expect(instanzen).toHaveLength(2);
      expect(instanzen[1]!.opt.sdkSessionId).toBeNull();
      // Der sichtbare Verlauf bleibt.
      expect(u.hole(un.id).nachrichten.filter((n) => n.art === 'nutzer')).toHaveLength(2);
    }
  });

  it('nach einem init bleibt die SDK-Session beim Ende der Laufzeit erhalten', () => {
    const { u, instanzen, speicher } = aufbau();
    const un = u.anlegen();
    speicher.unterhaltungAendern(un.id, { sdkSessionId: 'sdk-1' });
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    instanzen[0]!.melde({ art: 'init', sdkSessionId: 'sdk-1', anmeldequelle: 'claude_login', modell: 'claude-opus-5-5' });
    instanzen[0]!.melde({ art: 'fehler', code: FEHLER_SDK, text: 'weg' });
    expect(speicher.unterhaltung(un.id).sdkSessionId).toBe('sdk-1');
  });

  it('gibt höchstens das Restbudget, mindestens 0,01 USD an die Laufzeit', () => {
    const { u, instanzen, speicher } = aufbau();
    const un = u.anlegen();
    speicher.unterhaltungAendern(un.id, { kostenUsd: 5.2 });
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    expect(instanzen[0]!.opt.budgetUsd).toBe(0.01);
  });

  it('startet nach einer Budgetänderung beim nächsten Senden neu, aber nicht mitten in einer Runde', async () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    instanzen[0]!.melde(runde(1));
    instanzen[0]!.status = 'denkt';
    await u.aendern(un.id, { budgetUsd: 10 });
    u.sende(un.id, { text: 'b', anhangIds: [], kontext });
    expect(instanzen).toHaveLength(1);
    instanzen[0]!.status = 'fehler';
    u.sende(un.id, { text: 'c', anhangIds: [], kontext });
    expect(instanzen).toHaveLength(2);
    expect(instanzen[0]!.beendet).toBe(true);
    expect(instanzen[1]!.opt.budgetUsd).toBeCloseTo(9);
    expect(instanzen[1]!.gesendet.map((n) => n.text)).toEqual(['c']);
  });

  it('reicht Freigaben an die Laufzeit durch und meldet verfallene mit 409', () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    const lz = instanzen[0]!;
    lz.offene = [{ anfrageId: 'a1', toolUseId: 't', tool: 'konto_anlegen', stufe: 'normal', eingabe: {}, vorschau: null }];
    expect(u.hole(un.id).offeneAnfragen).toHaveLength(1);
    u.freigabe(un.id, 'a1', { entscheidung: 'freigeben' });
    expect(lz.antworten).toEqual([{ anfrageId: 'a1', antwort: { entscheidung: 'freigeben' } }]);
    expect(() => u.freigabe(un.id, 'a1', { entscheidung: 'freigeben' })).toThrow(expect.objectContaining({ code: 'FREIGABE_VERFALLEN', status: 409 }));
    expect(() => u.freigabe(999, 'a1', { entscheidung: 'freigeben' })).toThrow(expect.objectContaining({ code: 'NICHT_GEFUNDEN' }));
  });

  it('unterbrechen, Modellwechsel, löschen beendet die Laufzeit und entfernt Dateien', async () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    const lz = instanzen[0]!;
    await u.unterbrechen(un.id);
    expect(lz.unterbrochen).toBe(1);
    await u.aendern(un.id, { modell: 'claude-sonnet-5-5' });
    expect(lz.modelle).toEqual(['claude-sonnet-5-5']);
    expect(u.hole(un.id).unterhaltung.modell).toBe('claude-sonnet-5-5');
    const a = u.anhangSpeichern(un.id, 'rechnung.pdf', PDF);
    const pfad = (u as unknown as { speicher: AgentSpeicher }).speicher.anhang(a.id).pfad;
    expect(existsSync(pfad)).toBe(true);
    u.loeschen(un.id);
    expect(lz.beendet).toBe(true);
    expect(existsSync(pfad)).toBe(false);
    expect(u.liste()).toEqual([]);
    // Späte Ereignisse der beendeten Laufzeit dürfen nicht in die Sitzung zurückwerfen.
    expect(() => lz.melde(runde(0.1))).not.toThrow();
  });

  it('meldet einen gescheiterten Abbruch als Fehlerereignis und AppFehler', async () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    const empfangen: NummeriertesEreignis[] = [];
    u.abonniere(un.id, 0, (e) => empfangen.push(e));
    instanzen[0]!.unterbrechenFehler = new Error('interrupt kaputt');
    await expect(u.unterbrechen(un.id)).rejects.toMatchObject({ code: 'UNTERBRECHEN', status: 502 });
    expect(empfangen.at(-1)).toMatchObject({ art: 'fehler', code: 'UNTERBRECHEN' });
    expect(u.hole(un.id).nachrichten.at(-1)?.art).toBe('fehler');
  });

  it('startet nach gescheitertem Modellwechsel beim nächsten Senden mit dem neuen Modell', async () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    instanzen[0]!.modellFehler = new Error('setModel kaputt');
    await u.aendern(un.id, { modell: 'claude-sonnet-5-5' });
    u.sende(un.id, { text: 'b', anhangIds: [], kontext });
    expect(instanzen).toHaveLength(2);
    expect(instanzen[1]!.opt.modell).toBe('claude-sonnet-5-5');
  });

  it('Abonnenten vor dem Start und über einen Leerlauf-Neustart hinweg bekommen fortlaufende Nummern', () => {
    vi.useFakeTimers();
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    const empfangen: NummeriertesEreignis[] = [];
    u.abonniere(un.id, 0, (e) => empfangen.push(e));
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    instanzen[0]!.melde({ art: 'status', status: 'denkt' });
    instanzen[0]!.melde({ art: 'status', status: 'bereit' });
    vi.advanceTimersByTime(30 * 60 * 1000);
    expect(instanzen[0]!.beendet).toBe(true);
    expect(u.status().laufendeSitzungen).toBe(0);
    u.sende(un.id, { text: 'b', anhangIds: [], kontext });
    expect(instanzen).toHaveLength(2);
    instanzen[1]!.melde({ art: 'status', status: 'denkt' });
    expect(empfangen.map((e) => e.nr)).toEqual([1, 2, 3]);
  });

  it('beendet die Laufzeit nach 30 Minuten ohne Ereignis, Ereignisse halten sie am Leben', () => {
    vi.useFakeTimers();
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    vi.advanceTimersByTime(20 * 60 * 1000);
    instanzen[0]!.melde({ art: 'status', status: 'denkt' });
    vi.advanceTimersByTime(20 * 60 * 1000);
    expect(instanzen[0]!.beendet).toBe(false);
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(instanzen[0]!.beendet).toBe(true);
  });

  it('setzt die Nummerierung nach einem Server-Neustart hinter der Last-Event-ID fort', () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    const empfangen: NummeriertesEreignis[] = [];
    u.abonniere(un.id, 41, (e) => empfangen.push(e));
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    instanzen[0]!.melde({ art: 'status', status: 'denkt' });
    expect(empfangen.map((e) => e.nr)).toEqual([42]);
  });

  it('ein werfender Abonnent stört weder andere Abonnenten noch die Laufzeit', () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    const empfangen: NummeriertesEreignis[] = [];
    u.abonniere(un.id, 0, () => { throw new Error('Verbindung weg'); });
    u.abonniere(un.id, 0, (e) => empfangen.push(e));
    expect(() => instanzen[0]!.melde({ art: 'status', status: 'denkt' })).not.toThrow();
    expect(empfangen).toHaveLength(1);
  });

  it('Anhänge: Typ nach Signatur, Grenzen, Kontextzeile nennt sie', () => {
    const { u, instanzen } = aufbau();
    const un = u.anlegen();
    const a = u.anhangSpeichern(un.id, 'rechnung.pdf', PDF);
    expect(a).toMatchObject({ dateiname: 'rechnung.pdf', mime: 'application/pdf', groesseBytes: PDF.length });
    expect(() => u.anhangSpeichern(un.id, 'x.txt', Buffer.from('hallo'))).toThrow(expect.objectContaining({ code: 'BELEG_TYP' }));
    expect(() => u.anhangSpeichern(un.id, 'leer.pdf', Buffer.alloc(0))).toThrow(expect.objectContaining({ code: 'VALIDIERUNG' }));
    u.sende(un.id, { text: 'Lies die Rechnung', anhangIds: [a.id], kontext });
    expect(instanzen[0]!.gesendet[0]?.kontext.anhaenge.map((x) => x.id)).toEqual([a.id]);
    expect(() => u.sende(un.id, { text: 'x', anhangIds: [999], kontext })).toThrow(expect.objectContaining({ code: 'NICHT_GEFUNDEN' }));
  });

  it('Anhänge: höchstens 20 je Unterhaltung, fremde Anhänge nicht verwendbar', () => {
    const { u } = aufbau();
    const un = u.anlegen();
    const andere = u.anlegen();
    for (let i = 0; i < 20; i++) u.anhangSpeichern(un.id, `r${i}.pdf`, PDF);
    expect(() => u.anhangSpeichern(un.id, 'r20.pdf', PDF)).toThrow(expect.objectContaining({ code: 'VALIDIERUNG' }));
    const fremd = u.anhangSpeichern(andere.id, 'f.pdf', PDF);
    expect(() => u.sende(un.id, { text: 'x', anhangIds: [fremd.id], kontext })).toThrow(expect.objectContaining({ code: 'NICHT_GEFUNDEN' }));
  });

  it('status zählt laufende Sitzungen und kennt die Anmeldequelle der letzten Sitzung', () => {
    const { u, instanzen } = aufbau();
    expect(u.status()).toMatchObject({ anmeldequelle: 'unbekannt', standardModell: 'claude-opus-5-5', budgetUsd: 5, laufendeSitzungen: 0 });
    const un = u.anlegen();
    u.sende(un.id, { text: 'a', anhangIds: [], kontext });
    instanzen[0]!.melde({ art: 'init', sdkSessionId: 's', anmeldequelle: 'api_key', modell: 'claude-opus-5-5' });
    expect(u.status()).toMatchObject({ anmeldequelle: 'api_key', laufendeSitzungen: 1 });
    u.beendeAlle();
    expect(instanzen[0]!.beendet).toBe(true);
    expect(u.status().laufendeSitzungen).toBe(0);
  });
});

describe('Einstellungen des Assistenten', () => {
  it('liest Standardwerte, schreibt geprüfte Werte', () => {
    const db = testDb();
    expect(leseAgentEinstellungen(db)).toEqual({ modell: 'claude-opus-5-5', budgetUsd: 5 });
    expect(schreibeAgentEinstellungen(db, { modell: 'claude-sonnet-5-5', budgetUsd: 12.5 })).toEqual({ modell: 'claude-sonnet-5-5', budgetUsd: 12.5 });
    expect(() => schreibeAgentEinstellungen(db, { modell: 'gpt' as never, budgetUsd: 5 })).toThrow(expect.objectContaining({ code: 'VALIDIERUNG' }));
    expect(() => schreibeAgentEinstellungen(db, { modell: 'claude-opus-5-5', budgetUsd: 0 })).toThrow(expect.objectContaining({ code: 'VALIDIERUNG' }));
    db.prepare("UPDATE einstellung SET wert = 'unsinn' WHERE schluessel = 'agent_budget_usd'").run();
    expect(leseAgentEinstellungen(db).budgetUsd).toBe(5);
  });
});
