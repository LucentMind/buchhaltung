import { GEWST_ERSTATTUNG_KONTO, KST_ERSTATTUNG_KONTO } from '@buchhaltung/shared';
import { describe, expect, it } from 'vitest';
import { migrate } from '../src/db/connect';
import { Buchungen } from '../src/dienste/buchungen';
import { Geschaeftsjahre } from '../src/dienste/geschaeftsjahre';
import { pruefungen } from '../src/dienste/pruefungen';
import { ValidierungsFehler } from '../src/fehler';
import { testDb } from './helfer';

const zeile = (konto: string, seite: 'soll' | 'haben', betragCent: number) => ({ konto, seite, betragCent, steuerschluessel: null, erzeugtDurchSteuer: false });

describe('Plan D: Konten', () => {
  it('kennt die Erstattungskonten und führt 0867 inaktiv', () => {
    const db = testDb();
    const konto = db.prepare('SELECT nummer, name, typ, aktiv FROM konto WHERE nummer = ?');
    expect(konto.get(KST_ERSTATTUNG_KONTO)).toEqual({ nummer: '1549', name: 'Körperschaftsteuerrückforderung', typ: 'aktiv', aktiv: 1 });
    expect(konto.get(GEWST_ERSTATTUNG_KONTO)).toEqual({ nummer: '1540', name: 'Forderungen aus Gewerbesteuerüberzahlungen', typ: 'aktiv', aktiv: 1 });
    expect(konto.get('0867')).toMatchObject({ aktiv: 0 });
  });

  it('Migration 0010 setzt 0867 auch in einer Datenbank inaktiv, die es aktiv kennt', () => {
    const db = testDb();
    db.prepare(`UPDATE konto SET aktiv = 1 WHERE nummer = '0867'`).run();
    db.prepare('DELETE FROM schema_version WHERE version = 10').run();
    expect(migrate(db)).toEqual([10]);
    expect(db.prepare(`SELECT aktiv FROM konto WHERE nummer = '0867'`).get()).toEqual({ aktiv: 0 });
  });

  it('nur die Migration darf ein inaktives Konto bebuchen', () => {
    const db = testDb();
    const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
    const eingabe = { art: 'manuell' as const, datum: '2018-12-31', text: 'Verlust auf Altkonto', zeilen: [zeile('0867', 'soll', 3550), zeile('1200', 'haben', 3550)] };
    expect(() => buchungen.erstellen(eingabe)).toThrow(ValidierungsFehler);
    expect(() => buchungen.erstellen(eingabe, 'manuell')).toThrow(/inaktiv/);
    const b = buchungen.erstellen(eingabe, 'migration');
    expect(b.zeilen.map((z) => z.konto)).toEqual(['0867', '1200']);
    expect(() => buchungen.aendern(b.id, { ...eingabe, text: 'geändert' })).toThrow(/inaktiv/);
  });

  it('KONTO_INAKTIV meldet nur Buchungen, die nicht aus dem Import stammen', () => {
    const db = testDb();
    const buchungen = new Buchungen(db, new Geschaeftsjahre(db));
    buchungen.erstellen({ art: 'manuell', datum: '2018-12-31', text: 'Archiv', zeilen: [zeile('0867', 'soll', 3550), zeile('1200', 'haben', 3550)] }, 'migration');
    expect(pruefungen(db, 2018).map((p) => p.code)).not.toContain('KONTO_INAKTIV');
    buchungen.erstellen({ art: 'manuell', datum: '2018-06-30', text: 'Gebühr', zeilen: [zeile('4970', 'soll', 500), zeile('1200', 'haben', 500)] });
    db.prepare(`UPDATE konto SET aktiv = 0 WHERE nummer = '4970'`).run();
    expect(pruefungen(db, 2018).filter((p) => p.code === 'KONTO_INAKTIV').map((p) => p.konto)).toEqual(['4970']);
  });
});
