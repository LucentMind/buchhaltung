import { describe, expect, it } from 'vitest';
import { erkenneTrennzeichen, parseCsv, parseCsvBetrag, parseCsvDatum } from './csv';

describe('erkenneTrennzeichen', () => {
  it('erkennt Semikolon, Komma und Tab; Kommas in Anführungszeichen zählen nicht', () => {
    expect(erkenneTrennzeichen('Datum;Betrag;Text\n01.02.2025;-34,90;Bankgebühren\n')).toBe(';');
    expect(erkenneTrennzeichen('date,amount,text\n2025-02-01,-34.90,fee\n')).toBe(',');
    expect(erkenneTrennzeichen('a\tb\tc\n1\t2\t3\n')).toBe('\t');
    expect(erkenneTrennzeichen('"Müller, Hans";12,50;"x, y"\n')).toBe(';');
  });
});

describe('parseCsv', () => {
  it('liest Anführungszeichen, doppelte Anführungszeichen, CRLF und BOM', () => {
    expect(parseCsv('﻿a;"b;c";"d ""e"""\r\n1;2;3\n\n', ';')).toEqual([['a', 'b;c', 'd "e"'], ['1', '2', '3']]);
    expect(parseCsv('a,b\n"x\ny",2', ',')).toEqual([['a', 'b'], ['x\ny', '2']]);
    expect(parseCsv('', ';')).toEqual([]);
  });

  it('wertet ein Anführungszeichen mitten im Feld als normales Zeichen', () => {
    expect(parseCsv('a;Zoll 5" Rohr;c\n1;2;3', ';')).toEqual([['a', 'Zoll 5" Rohr', 'c'], ['1', '2', '3']]);
  });

  it('wirft bei nicht geschlossenem Anführungszeichen', () => {
    expect(() => parseCsv('a;"b\n1;2', ';')).toThrow(/Nicht geschlossenes Anführungszeichen/);
  });
});

describe('parseCsvBetrag', () => {
  it('liest deutsche und englische Schreibweise mit Vorzeichen', () => {
    expect(parseCsvBetrag('-1.234,56', ',')).toBe(-123_456);
    expect(parseCsvBetrag('12,5', ',')).toBe(1250);
    expect(parseCsvBetrag('+ 34,90 €', ',')).toBe(3490);
    expect(parseCsvBetrag('1,234.56', '.')).toBe(123_456);
    expect(parseCsvBetrag('-0.5', '.')).toBe(-50);
    expect(() => parseCsvBetrag('abc', ',')).toThrow(/Ungültiger Betrag/);
    expect(() => parseCsvBetrag('', ',')).toThrow(/Leerer Betrag/);
  });

  it('wirft bei falschem Dezimaltrenner statt still zu skalieren', () => {
    expect(() => parseCsvBetrag('12.50', ',')).toThrow(/Ungültiger Betrag/);
    expect(() => parseCsvBetrag('1,5', '.')).toThrow(/Ungültiger Betrag/);
    expect(() => parseCsvBetrag('1.2345,00', ',')).toThrow(/Ungültiger Betrag/);
    expect(() => parseCsvBetrag('1,234,5', '.')).toThrow(/Ungültiger Betrag/);
  });

  it('liest EUR-Präfix und mehrfache Tausendergruppen', () => {
    expect(parseCsvBetrag('EUR -12,50', ',')).toBe(-1250);
    expect(parseCsvBetrag('1.234.567,89', ',')).toBe(123_456_789);
  });

  it('liefert für -0,00 eine positive Null', () => {
    expect(Object.is(parseCsvBetrag('-0,00', ','), 0)).toBe(true);
  });
});

describe('parseCsvDatum', () => {
  it('liest TT.MM.JJJJ, zweistellige Jahre und ISO', () => {
    expect(parseCsvDatum('28.02.2025', 'TT.MM.JJJJ')).toBe('2025-02-28');
    expect(parseCsvDatum('5.3.25', 'TT.MM.JJJJ')).toBe('2025-03-05');
    expect(parseCsvDatum('2025-02-28', 'JJJJ-MM-TT')).toBe('2025-02-28');
    expect(() => parseCsvDatum('30.02.2025', 'TT.MM.JJJJ')).toThrow(/Ungültiges Datum/);
    expect(() => parseCsvDatum('2025-02-28', 'TT.MM.JJJJ')).toThrow(/Ungültiges Datum/);
  });
});

describe('CSV Randfälle', () => {
  it('einzelnes \r trennt Zeilen; zu große Beträge werfen', () => {
    expect(parseCsv('a;b\r1;2\r', ';')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a;b\r\n1;2\r\n', ';')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a;"x\ry"\r', ';')).toEqual([['a', 'x\ry']]);
    expect(() => parseCsvBetrag('99999999999999999,00', ',')).toThrow(/zu groß/);
  });
});
