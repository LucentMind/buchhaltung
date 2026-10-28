import { describe, expect, it } from 'vitest';
import { LESE_TOOLS, SCHREIB_TOOLS, STUFEN, istSchreibTool, kurzname } from '../src/werkzeuge/stufen';

describe('Freigabestufen', () => {
  it('kennt für jedes Schreib-Tool genau eine Stufe', () => {
    for (const t of SCHREIB_TOOLS) expect(['normal', 'buchung', 'kritisch']).toContain(STUFEN[t]);
    expect(Object.keys(STUFEN).sort()).toEqual([...SCHREIB_TOOLS].sort());
  });
  it('Löschen, Storno und Jahresabschluss sind kritisch, Buchungen haben die Buchungskarte', () => {
    expect(STUFEN.buchung_loeschen).toBe('kritisch');
    expect(STUFEN.buchung_stornieren).toBe('kritisch');
    expect(STUFEN.jahr_abschliessen).toBe('kritisch');
    expect(STUFEN.buchung_erstellen).toBe('buchung');
    expect(STUFEN.konto_anlegen).toBe('normal');
  });
  it('kurzname und istSchreibTool', () => {
    expect(kurzname('mcp__buchhaltung__buchung_erstellen')).toBe('buchung_erstellen');
    expect(kurzname('Read')).toBe('Read');
    expect(istSchreibTool('mcp__buchhaltung__buchung_erstellen')).toBe(true);
    expect(istSchreibTool('mcp__buchhaltung__saldenliste')).toBe(false);
    expect(LESE_TOOLS).toContain('saldenliste');
    expect(new Set([...LESE_TOOLS, ...SCHREIB_TOOLS]).size).toBe(LESE_TOOLS.length + SCHREIB_TOOLS.length);
  });
  it('istSchreibTool lässt Prototyp-Schlüssel nicht durch', () => {
    for (const n of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
      expect(istSchreibTool(`mcp__buchhaltung__${n}`)).toBe(false);
    }
  });
});
