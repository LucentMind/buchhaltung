import { describe, expect, it } from 'vitest';
import { AgentSpeicher } from '../src/agent/speicher';
import { NichtGefundenFehler } from '../src/fehler';
import { testDb } from './helfer';

describe('AgentSpeicher', () => {
  it('legt Unterhaltungen an, listet nach Änderung, ändert und löscht', () => {
    const s = new AgentSpeicher(testDb());
    const u = s.unterhaltungAnlegen('claude-opus-5-5', 5);
    expect(u).toMatchObject({ titel: 'Neue Unterhaltung', modell: 'claude-opus-5-5', budgetUsd: 5, kostenUsd: 0, sdkSessionId: null, anmeldequelle: 'unbekannt' });
    const u2 = s.unterhaltungAnlegen('claude-sonnet-5-5', 5);
    s.unterhaltungAendern(u.id, { titel: 'Adobe buchen', sdkSessionId: 'sdk-1', anmeldequelle: 'claude_login', kostenUsd: 0.12 });
    expect(s.unterhaltungen().map((x) => x.id)).toEqual([u.id, u2.id]);
    expect(s.unterhaltung(u.id)).toMatchObject({ titel: 'Adobe buchen', sdkSessionId: 'sdk-1', anmeldequelle: 'claude_login', kostenUsd: 0.12 });
    s.unterhaltungLoeschen(u.id);
    expect(() => s.unterhaltung(u.id)).toThrow(NichtGefundenFehler);
  });

  it('schreibt Nachrichten in Reihenfolge, aktualisiert über referenz und löscht mit der Unterhaltung', () => {
    const db = testDb();
    const s = new AgentSpeicher(db);
    const u = s.unterhaltungAnlegen('claude-opus-5-5', 5);
    s.nachrichtSchreiben(u.id, 'nutzer', { text: 'Hallo' });
    s.nachrichtSchreiben(u.id, 'freigabe', { anfrageId: 'a1', ergebnis: null }, 'a1');
    expect(s.nachrichtAktualisieren(u.id, 'a1', { anfrageId: 'a1', ergebnis: 'freigegeben' })).toBe(true);
    expect(s.nachrichtAktualisieren(u.id, 'gibt-es-nicht', {})).toBe(false);
    const n = s.nachrichten(u.id);
    expect(n.map((x) => [x.folge, x.art])).toEqual([[1, 'nutzer'], [2, 'freigabe']]);
    expect(n[1]?.inhalt).toEqual({ anfrageId: 'a1', ergebnis: 'freigegeben' });
    s.titelSetzenFallsLeer(u.id, 'Bitte buche die Adobe-Rechnung vom 12. März über 59,99 Euro mit Reverse Charge');
    const titel = s.unterhaltung(u.id).titel;
    expect(titel).toHaveLength(70);
    expect(titel.endsWith('…')).toBe(true);
    expect(titel.startsWith('Bitte buche die Adobe-Rechnung')).toBe(true);
    s.titelSetzenFallsLeer(u.id, 'anderer Text');
    expect(s.unterhaltung(u.id).titel).toMatch(/^Bitte buche/);
    s.unterhaltungLoeschen(u.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM agent_nachricht').get()).toEqual({ n: 0 });
  });

  it('verwaltet Anhänge und markiert sie als Beleg', () => {
    const s = new AgentSpeicher(testDb());
    const u = s.unterhaltungAnlegen('claude-opus-5-5', 5);
    const a = s.anhangAnlegen(u.id, 'rechnung.pdf', 'application/pdf', 1234, 'C:/daten/agent/arbeitsordner/1/1.pdf');
    expect(s.anhaenge(u.id)).toHaveLength(1);
    expect(s.anhang(a.id).pfad).toBe('C:/daten/agent/arbeitsordner/1/1.pdf');
    s.anhangAlsBeleg(a.id, 'f'.repeat(64));
    expect(s.anhaenge(u.id)[0]?.belegSha256).toBe('f'.repeat(64));
    expect(() => s.anhang(999)).toThrow(NichtGefundenFehler);
  });
});
