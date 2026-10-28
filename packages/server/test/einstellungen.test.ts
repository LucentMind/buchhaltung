import { describe, expect, it } from 'vitest';
import { leseEinstellungen, schreibeEinstellungen } from '../src/dienste/einstellungen';
import { testDb } from './helfer';

describe('Einstellungen', () => {
  it('liefert Defaults, speichert und liest zurück', () => {
    const db = testDb();
    expect(leseEinstellungen(db)).toEqual({ hebesatzProzent: 0, verlustvortragKstCent: 0, verlustvortragGewstCent: 0, verlustvortragStandJahr: null });
    const neu = { hebesatzProzent: 400, verlustvortragKstCent: 612_345, verlustvortragGewstCent: 612_345, verlustvortragStandJahr: 2024 };
    expect(schreibeEinstellungen(db, neu)).toEqual(neu);
    expect(leseEinstellungen(db)).toEqual(neu);
    schreibeEinstellungen(db, { ...neu, verlustvortragStandJahr: null });
    expect(leseEinstellungen(db).verlustvortragStandJahr).toBeNull();
  });
});
