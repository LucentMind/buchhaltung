import { describe, expect, it } from 'vitest';
import { testDb } from './helfer';

describe('Migration 0009 Belegeingang', () => {
  it('legt beleg_eingang und belegeingang_lauf an und setzt die Standard-Einstellungen', () => {
    const db = testDb();
    const tabellen = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]).map((r) => r.name);
    expect(tabellen).toEqual(expect.arrayContaining(['beleg_eingang', 'belegeingang_lauf']));
    const werte = Object.fromEntries((db.prepare(`SELECT schluessel, wert FROM einstellung WHERE schluessel LIKE 'belegeingang_%'`).all() as { schluessel: string; wert: string }[]).map((r) => [r.schluessel, r.wert]));
    expect(werte).toEqual({ belegeingang_claude: 'manuell', belegeingang_deckel_usd: '2', belegeingang_modell: 'claude-sonnet-5-5' });
  });

  it('erzwingt eindeutige Prüfsumme, gültigen Status und positiven Betrag', () => {
    const db = testDb();
    const einfuegen = db.prepare(`INSERT INTO beleg_eingang (sha256, dateiname, mime, groesse_bytes, quelle, status, betrag_cent) VALUES (?, 'a.pdf', 'application/pdf', 10, 'ablage', ?, ?)`);
    einfuegen.run('a'.repeat(64), 'erkannt', 100);
    expect(() => einfuegen.run('a'.repeat(64), 'erkannt', 100)).toThrow(/UNIQUE/);
    expect(() => einfuegen.run('b'.repeat(64), 'unbekannt', 100)).toThrow(/CHECK/);
    expect(() => einfuegen.run('c'.repeat(64), 'erkannt', 0)).toThrow(/CHECK/);
  });
});
