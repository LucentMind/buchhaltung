import { describe, expect, it } from 'vitest';
import { BUNDESLAENDER, BUNDESLAND_NAMEN, bundesfinanzamtsnummer, pruefeSteuernummer, steuernummer13, steuernummerBeispiel, steuernummerForm, type Bundesland } from './steuernummer';

const ERWARTET: Record<Bundesland, [string, string]> = {
  BW: ['93/815/08152', '2893081508152'], BY: ['181/815/08155', '9181081508155'], BE: ['21/815/08150', '1121081508150'],
  BB: ['048/815/08155', '3048081508155'], HB: ['75 815 08152', '2475081508152'], HH: ['02/815/08156', '2202081508156'],
  HE: ['013 815 08153', '2613081508153'], MV: ['079/815/08151', '4079081508151'], NI: ['24/815/08151', '2324081508151'],
  NW: ['133/8150/8159', '5133081508159'], RP: ['22/815/08154', '2722081508154'], SL: ['10/815/08182', '1010081508182'],
  SN: ['201/123/12340', '3201012312340'], ST: ['101/815/08154', '3101081508154'], SH: ['29 815 08158', '2129081508158'],
  TH: ['151/815/08156', '4151081508156'],
};

describe('Steuernummer je Land', () => {
  it('kennt alle 16 Länder mit Namen', () => {
    expect(BUNDESLAENDER).toHaveLength(16);
    expect(BUNDESLAND_NAMEN.NW).toBe('Nordrhein-Westfalen');
  });
  it.each(BUNDESLAENDER)('%s: Beispiel → 13-stellige ELSTER-Form und Bundesfinanzamtsnummer', (land) => {
    const [eingabe, elster] = ERWARTET[land];
    expect(steuernummerBeispiel(land)).toBe(eingabe);
    expect(pruefeSteuernummer(eingabe, land)).toBe(true);
    expect(steuernummer13(eingabe, land)).toBe(elster);
    expect(steuernummer13(eingabe, land)).toHaveLength(13);
    expect(bundesfinanzamtsnummer(eingabe, land)).toBe(elster.slice(0, 4));
  });
  it('toleriert Schrägstrich, Leerzeichen und Ränder als Trenner', () => {
    expect(steuernummer13(' 181 815 08155 ', 'BY')).toBe('9181081508155');
    expect(steuernummer13('75/815/08152', 'HB')).toBe('2475081508152');
  });
  it('lehnt fremde Formen und falsche Anfangsziffern ab', () => {
    expect(pruefeSteuernummer('18181508155', 'BY')).toBe(false);
    expect(pruefeSteuernummer('12/345/67890', 'BY')).toBe(false);
    expect(pruefeSteuernummer('181/815/08155', 'NW')).toBe(false);
    expect(pruefeSteuernummer('148/815/08155', 'BB')).toBe(false);
    expect(pruefeSteuernummer('101/815/08154', 'SN')).toBe(false);
    expect(() => steuernummer13('abc', 'BY')).toThrow(/FFF\/BBB\/UUUUP \(Bayern\)/);
  });
  it('Saarland: akzeptiert den Finanzamtsblock mit und ohne führende Null', () => {
    expect(steuernummer13('010/815/08182', 'SL')).toBe('1010081508182');
    expect(steuernummer13('10/815/08182', 'SL')).toBe('1010081508182');
    expect(pruefeSteuernummer('110/815/08182', 'SL')).toBe(false);
    expect(pruefeSteuernummer('010/815/08182', 'RP')).toBe(false);
  });
  it('nennt die Eingabeform', () => {
    expect(steuernummerForm('NW')).toBe('FFF/BBBB/UUUP');
    expect(steuernummerForm('HE')).toBe('0FF BBB UUUUP');
  });
});
