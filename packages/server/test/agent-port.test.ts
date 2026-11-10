import { PortFehler } from '@buchhaltung/agent';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { erstellePort } from '../src/agent/port';
import { AgentSpeicher } from '../src/agent/speicher';
import { buildApp, type Dienste } from '../src/app';
import { leseProtokoll } from '../src/dienste/protokoll';
import { setzeMusterStammdaten, testDb } from './helfer';

function aufbau() {
  const db = testDb();
  const datenOrdner = mkdtempSync(join(tmpdir(), 'agent-port-'));
  const app = buildApp({ db, datenOrdner, jetzt: () => Date.UTC(2026, 9, 28) });
  const dienste = (app as unknown as { dienste: Dienste }).dienste;
  const speicher = new AgentSpeicher(db);
  const u = speicher.unterhaltungAnlegen('claude-opus-5-5', 5);
  return { db, dienste, speicher, u, datenOrdner, port: erstellePort(dienste, speicher, u.id) };
}

const adobe = { art: 'einfach' as const, datum: '2026-03-12', text: 'Adobe', richtung: 'ausgabe' as const, bruttoCent: 5999, finanzkonto: '1200', gegenkonto: '4964', steuerschluessel: 'RC19_EU' as const, vorlageId: null };

describe('Port-Adapter', () => {
  it('legt Buchungen an und protokolliert mit Begründung, auch im offenen Jahr', () => {
    const { db, port, u } = aufbau();
    port.kontoAnlegen({ nummer: '4964', name: 'Software-Abos', typ: 'aufwand', taxonomiePosition: null, aktiv: true });
    const b = port.buchungErstellen(adobe);
    expect(b.zeilen.map((z) => [z.konto, z.seite, z.betragCent])).toEqual([['4964', 'soll', 5999], ['1577', 'soll', 1140], ['1787', 'haben', 1140], ['1200', 'haben', 5999]]);
    const p = leseProtokoll(db, 2026);
    expect(p[0]).toMatchObject({ buchungId: b.id, aktion: 'erstellt', begruendung: `Assistent · Unterhaltung ${u.id}` });
    expect(port.buchungenSuchen({ jahr: 2026, text: 'ado', limit: 10 })).toHaveLength(1);
    expect(port.buchungenSuchen({ jahr: 2026, konto: '1577', limit: 10 })).toHaveLength(1);
    expect(port.buchungenSuchen({ jahr: 2026, betragCent: 1140, limit: 10 })).toHaveLength(1);
    expect(port.buchungenSuchen({ jahr: 2026, text: 'nix', limit: 10 })).toHaveLength(0);
    expect(port.buchung(b.id).id).toBe(b.id);
    expect(port.belegnummerVorschlag('2026-03-20')).toBe('2026-03-002');
  });

  it('übersetzt Validierungs- und Fachfehler in PortFehler', () => {
    const { port } = aufbau();
    expect(() => port.buchungErstellen({ ...adobe, bruttoCent: 59.99 } as never)).toThrow(PortFehler);
    try {
      port.buchungErstellen({ ...adobe, bruttoCent: 59.99 } as never);
    } catch (e) {
      expect(e).toMatchObject({ code: 'VALIDIERUNG', status: 400 });
      expect((e as PortFehler).details).toBeDefined();
    }
    expect(() => port.buchung(999)).toThrow(expect.objectContaining({ code: 'NICHT_GEFUNDEN', status: 404 }));
  });

  it('meldet die Jahressperre als JAHR_GESPERRT mit 423', () => {
    const { port, dienste } = aufbau();
    dienste.jahre.sicherstellen(2024);
    dienste.jahre.abschliessen(2024);
    expect(() => port.buchungErstellen({ ...adobe, datum: '2024-05-05', steuerschluessel: 'KEIN', gegenkonto: '4970' })).toThrow(expect.objectContaining({ code: 'JAHR_GESPERRT', status: 423 }));
  });

  it('ändert, storniert und löscht mit Begründung', () => {
    const { db, port } = aufbau();
    const b = port.buchungErstellen({ ...adobe, steuerschluessel: 'KEIN', gegenkonto: '4970' });
    port.buchungAendern(b.id, { ...adobe, steuerschluessel: 'KEIN', gegenkonto: '4970', bruttoCent: 4999 });
    const s = port.buchungStornieren(b.id);
    expect(s.stornoFuerId).toBe(b.id);
    port.buchungLoeschen(s.id);
    expect(leseProtokoll(db, 2026).map((p) => p.aktion)).toEqual(['geloescht', 'erstellt', 'geaendert', 'erstellt']);
    expect(leseProtokoll(db, 2026).every((p) => p.begruendung?.startsWith('Assistent'))).toBe(true);
  });

  it('hängt einen Anhang als Beleg an und merkt sich den Hash', () => {
    const { port, speicher, u, datenOrdner } = aufbau();
    const pfad = join(datenOrdner, 'rechnung.pdf');
    writeFileSync(pfad, Buffer.from('%PDF-1.4 test'));
    const a = speicher.anhangAnlegen(u.id, 'rechnung.pdf', 'application/pdf', 13, pfad);
    const b = port.buchungErstellen({ ...adobe, steuerschluessel: 'KEIN', gegenkonto: '4970' });
    const belege = port.belegAnhaengen(b.id, a.id);
    expect(belege).toHaveLength(1);
    expect(speicher.anhang(a.id).belegSha256).toBe(belege[0]!.sha256);
    expect(port.anhaenge()[0]).toMatchObject({ id: a.id, pfad, belegSha256: belege[0]!.sha256 });
    expect(port.belegEntfernen(b.id, belege[0]!.sha256)).toEqual([]);
  });

  it('verweigert fremde Anhänge und meldet fehlende Dateien als NICHT_GEFUNDEN', () => {
    const { port, speicher, u, datenOrdner } = aufbau();
    const pfad = join(datenOrdner, 'fremd.pdf');
    writeFileSync(pfad, Buffer.from('%PDF-1.4 test'));
    const andere = speicher.unterhaltungAnlegen('claude-opus-5-5', 5);
    const fremd = speicher.anhangAnlegen(andere.id, 'fremd.pdf', 'application/pdf', 13, pfad);
    const weg = speicher.anhangAnlegen(u.id, 'weg.pdf', 'application/pdf', 13, join(datenOrdner, 'weg.pdf'));
    const b = port.buchungErstellen({ ...adobe, steuerschluessel: 'KEIN', gegenkonto: '4970' });
    expect(() => port.belegAnhaengen(b.id, fremd.id)).toThrow(expect.objectContaining({ code: 'NICHT_GEFUNDEN', status: 404 }));
    expect(() => port.belegAnhaengen(b.id, weg.id)).toThrow(expect.objectContaining({ code: 'NICHT_GEFUNDEN', status: 404 }));
    expect(speicher.anhang(fremd.id).belegSha256).toBeNull();
  });

  it('lesende Methoden liefern die Daten der Dienste', () => {
    const { port } = aufbau();
    expect(port.geschaeftsjahre()).toEqual([]);
    expect(port.konten(true).some((k) => k.nummer === '1200')).toBe(true);
    port.buchungErstellen({ ...adobe, steuerschluessel: 'KEIN', gegenkonto: '4970' });
    expect((port.saldenliste(2026) as { konto: string }[]).some((z) => z.konto === '1200')).toBe(true);
    expect((port.kontenblatt(2026, '1200') as { zeilen: unknown[] }).zeilen).toHaveLength(1);
    expect(port.dashboard(2026)).toMatchObject({ jahr: 2026 });
    expect(Array.isArray(port.pruefungen(2026))).toBe(true);
    expect(port.abschlussStatus(2026)).toMatchObject({ jahr: 2026 });
    expect(port.auswertung(2026, 'guv')).toBeDefined();
    expect(port.vorlagen().length).toBeGreaterThan(0);
    expect(port.anlagen()).toEqual([]);
    expect(port.klaerungen('offen')).toEqual([]);
    expect(Array.isArray(port.fristen(2026))).toBe(true);
    expect(port.ustva(2026)).toMatchObject({ jahr: 2026, einstellung: null });
    expect(Array.isArray(port.protokoll(undefined, 10))).toBe(true);
    expect(port.einstellungen()).toHaveProperty('hebesatzProzent');
    expect(port.stammdaten()).toHaveProperty('firma');
  });

  it('schreibende Stammdaten-Methoden laufen durch die Dienste', () => {
    const { port } = aufbau();
    port.kontoAnlegen({ nummer: '4964', name: 'Software-Abos', typ: 'aufwand', taxonomiePosition: null, aktiv: true });
    const v = port.vorlageAnlegen({ name: 'Hosting', textMuster: 'Hetzner', gegenkonto: '4964', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'VST19', importRegex: null, projektId: null });
    port.vorlageAendern(v.id, { name: 'Hosting Hetzner', textMuster: 'Hetzner', gegenkonto: '4964', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'VST19', importRegex: null, projektId: null });
    port.vorlageLoeschen(v.id);
    const a = port.anlageAnlegen({ bezeichnung: 'Laptop', konto: '0490', afaKonto: '4830', anschaffungDatum: '2026-01-10', anschaffungCent: 150000, nutzungsdauerMonate: 36, methode: 'linear', restwertCent: 0, abgangDatum: null, anschaffungsBuchungId: null, buchwertStartCent: null, buchwertStartJahr: null });
    expect(port.afaPlan(a.id, 2028)).toHaveLength(3);
    port.anlageLoeschen(a.id);
    port.fristErledigt(2026, 'ust', '2026-07-31', '');
    expect((port.fristen(2026) as { art: string; erledigtAm: string | null }[]).find((f) => f.art === 'ust')?.erledigtAm).toBe('2026-07-31');
    expect(port.einstellungenSchreiben({ hebesatzProzent: 490, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: null }).hebesatzProzent).toBe(490);
  });

  it('vorlageAendern ohne projektId behält das Projekt, mit null löscht es', () => {
    const { port, db } = aufbau();
    port.kontoAnlegen({ nummer: '4964', name: 'Software-Abos', typ: 'aufwand', taxonomiePosition: null, aktiv: true });
    const projekt = Number(db.prepare(`INSERT INTO projekt (name, kuerzel, status, start_datum) VALUES ('Alpha', 'AL', 'aktiv', '2025-01-01')`).run().lastInsertRowid);
    const basis = { name: 'Hosting', textMuster: 'Hetzner', gegenkonto: '4964', finanzkonto: '1200', richtung: 'ausgabe', steuerschluessel: 'VST19', importRegex: null } as const;
    const v = port.vorlageAnlegen({ ...basis, projektId: projekt });
    expect((port.vorlageAendern(v.id, { ...basis, name: 'Hosting 2' } as never) as { projektId: number | null }).projektId).toBe(projekt);
    expect((port.vorlageAendern(v.id, { ...basis, projektId: null }) as { projektId: number | null }).projektId).toBeNull();
  });

  it('stammdaten_schreiben ändert nur übergebene Felder', () => {
    const { port, db } = aufbau();
    setzeMusterStammdaten(db);
    const vorher = port.stammdaten();
    const nachher = port.stammdatenSchreiben({ finanzamt: 'Finanzamt München' });
    expect(nachher).toEqual({ ...vorher, finanzamt: 'Finanzamt München' });
  });

  it('Rechnungs-Werkzeuge: Entwurf anlegen und lesen, Festschreiben gibt es nicht', () => {
    const { port, db } = aufbau();
    setzeMusterStammdaten(db);
    const kunde = port.kundeAnlegen({ typ: 'unternehmen', name: 'Kundenfirma GmbH' }) as { id: number };
    const position = { text: 'Beratung', mengeMilli: 1000, preisCent: 100_000, steuersatz: 19, erloeskonto: '8400' };
    const entwurf = { kundeId: kunde.id, rechnungsdatum: '2026-11-02', leistungVon: '2026-10-01', preisart: 'netto', positionen: [position] };
    const e = port.rechnungEntwurfAnlegen(entwurf) as { id: number; status: string; bruttoCent: number };
    expect(e).toMatchObject({ status: 'entwurf', bruttoCent: 119_000 });
    expect((port.rechnungen({ status: 'entwurf' }) as unknown[]).length).toBe(1);
    expect(port.rechnung(e.id)).toMatchObject({ id: e.id, status: 'entwurf' });
    const geaendert = port.rechnungEntwurfAendern(e.id, { ...entwurf, betreff: 'Neu' }) as { betreff: string };
    expect(geaendert.betreff).toBe('Neu');
    expect(port.kunden() as unknown[]).toHaveLength(1);
    expect(Array.isArray(port.artikel())).toBe(true);
    expect(Array.isArray(port.offenePosten('2026-11-30'))).toBe(true);
    expect(Array.isArray(port.offenePosten())).toBe(true);
    expect(() => port.rechnung(999)).toThrow(expect.objectContaining({ code: 'NICHT_GEFUNDEN' }));
    expect('rechnungFestschreiben' in port).toBe(false);
  });

  it('rechnungEntwurfAendern behält nicht übergebene Felder', () => {
    const { port, db } = aufbau();
    setzeMusterStammdaten(db);
    const kunde = port.kundeAnlegen({ typ: 'unternehmen', name: 'Kundenfirma GmbH' }) as { id: number };
    const position = { text: 'Beratung', mengeMilli: 1000, preisCent: 100_000, steuersatz: 19, erloeskonto: '8400' };
    const entwurf = { kundeId: kunde.id, betreff: 'Projekt', rechnungsdatum: '2026-11-02', leistungVon: '2026-10-01', leistungBis: '2026-10-31', preisart: 'netto', kopftext: 'Hallo', fusstext: 'Danke', zahlungstext: 'Bitte zahlen', kaeuferreferenz: 'PO-7', format: 'xrechnung', positionen: [position] };
    const e = port.rechnungEntwurfAnlegen(entwurf) as { id: number };
    const neu = port.rechnungEntwurfAendern(e.id, { positionen: [{ ...position, text: 'Workshop', mengeMilli: 2000 }] }) as {
      kopftext: string; fusstext: string; zahlungstext: string; kaeuferreferenz: string; format: string; betreff: string; leistungBis: string; bruttoCent: number; positionen: { text: string }[];
    };
    expect(neu).toMatchObject({ kopftext: 'Hallo', fusstext: 'Danke', zahlungstext: 'Bitte zahlen', kaeuferreferenz: 'PO-7', format: 'xrechnung', betreff: 'Projekt', leistungBis: '2026-10-31', bruttoCent: 238_000 });
    expect(neu.positionen.map((p) => p.text)).toEqual(['Workshop']);
    const nurText = port.rechnungEntwurfAendern(e.id, { kopftext: 'Neu', fusstext: null }) as { kopftext: string; fusstext: string | null; positionen: unknown[] };
    expect(nurText).toMatchObject({ kopftext: 'Neu', fusstext: null });
    expect(nurText.positionen).toHaveLength(1);
  });
});
