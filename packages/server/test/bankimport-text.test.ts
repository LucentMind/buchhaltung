import { describe, expect, it } from 'vitest';
import { entgeltAusText, gegenparteiSchluessel, kurztext, landVorschlag, textTeile } from '../src/dienste/bankimportText';

const CLOUD = 'CLOUDABO* TEAM SUB, SAN FRANCISC O  US Karte Nr. 4111 11XX XXXX 1111 Kartenzahlung Business Card Premium Debit 2026-10-12 06:29:25 Entgelt Auslandseinsatz: 0,27 EUR';
const WEBHOST = 'Webhost Online Ser ADYBDEB2 DE02120300000000202051 WH0000TEST000001 End-to-End-Ref.: NOTPROVIDED Kundenreferenz: 00000000000000000000000000000001';
const VERSAND = 'VERSANDHAUS EU S.A R.L., NIEDERLASSUNG D EUTSCHLAND 302-0000000-0000001 Versandhaus.de 1ABCD EFGH2IJK3 End-to-End-Ref.: 1ABCDEFGH2IJK3 Mandatsref: Q.:test Gläubiger-ID: DE98ZZZ09999999999';

describe('entgeltAusText', () => {
  it('liest das Auslandseinsatzentgelt', () => {
    expect(entgeltAusText(CLOUD)).toBe(27);
    expect(entgeltAusText('LERNPORTAL … Entgelt Auslandseinsatz: 5,61 EUR')).toBe(561);
    expect(entgeltAusText('Entgelt Auslandseinsatz: 1.234,56 EUR')).toBe(123_456);
    expect(entgeltAusText('Entgelt Auslandseinsatz: 1234,56 EUR')).toBe(123_456);
  });
  it('ist 0 ohne Entgelt', () => {
    expect(entgeltAusText('Kontoführung Konto 0532013000 EUR')).toBe(0);
  });
});

describe('kurztext', () => {
  it('schneidet vor Kartennummer, Referenzen und IBAN ab und zieht Leerzeichen zusammen', () => {
    expect(kurztext(CLOUD)).toBe('CLOUDABO* TEAM SUB, SAN FRANCISC O US');
    expect(kurztext(WEBHOST)).toBe('Webhost Online Ser ADYBDEB2');
    expect(kurztext(VERSAND)).toBe('VERSANDHAUS EU S.A R.L., NIEDERLASSUNG D EUTSCHLAND 302-0000000-0000001 Versandhaus.de 1ABCD EFGH2IJK3');
    expect(kurztext('Beispiel Software GmbH R-00002, R-00003 End-to-End-Ref.: NOTPROVIDED')).toBe('Beispiel Software GmbH R-00002, R-00003');
  });
});

describe('gegenparteiSchluessel', () => {
  it('nimmt das erste Wort mit mindestens drei Zeichen in Großbuchstaben', () => {
    expect(gegenparteiSchluessel('CLOUDABO* TEAM SUB, SAN FRANCISC')).toBe('CLOUDABO');
    expect(gegenparteiSchluessel('Beispiel Software GmbH · R-00002')).toBe('BEISPIEL');
    expect(gegenparteiSchluessel('TEXTKI *PLUS SUBSCR')).toBe('TEXTKI');
    expect(gegenparteiSchluessel('Kontoführung')).toBe('KONTOFÜHRUNG');
    expect(gegenparteiSchluessel('- / ·')).toBeNull();
  });
});

describe('landVorschlag', () => {
  it('EU-Land → RC19_EU, Drittland → RC19_DRITT, DE und Unbekanntes → null', () => {
    expect(landVorschlag('CLOUDABO* TEAM SUB, SAN FRANCISC O US')).toEqual({ land: 'US', steuerschluessel: 'RC19_DRITT' });
    expect(landVorschlag('TEXTKI *PLUS SUBSCR, DUBLIN IE')).toEqual({ land: 'IE', steuerschluessel: 'RC19_EU' });
    expect(landVorschlag('Firma GmbH, BERLIN DE')).toBeNull();
    expect(landVorschlag('Firma, IRGENDWO XX')).toBeNull();
    expect(landVorschlag('Webhost Online Ser ADYBDEB2')).toBeNull();
  });
});

describe('textTeile', () => {
  it('Gegenpartei aus der Spalte, Zweck aus der Spalte', () => {
    expect(textTeile({ kurztext: 'Beispiel Software GmbH R-00002, R-00003', partei: 'Beispiel Software GmbH', zweck: 'R-00002, R-00003' })).toEqual({ gegenpartei: 'Beispiel Software GmbH', buchungstext: 'Beispiel Software GmbH · R-00002, R-00003' });
  });
  it('ohne Zweck-Spalte: Kurztext als Zweck, wenn er nicht mit der Gegenpartei beginnt', () => {
    expect(textTeile({ kurztext: 'Kontoführungsentgelt 02/2025', partei: 'Sparkasse', zweck: '' }).buchungstext).toBe('Sparkasse · Kontoführungsentgelt 02/2025');
    expect(textTeile({ kurztext: 'CLOUDABO* TEAM SUB, SAN FRANCISC O US', partei: 'CLOUDABO* TEAM SUB, SAN FRANCISC', zweck: '' }).buchungstext).toBe('CLOUDABO* TEAM SUB, SAN FRANCISC');
  });
  it('ohne Parteispalte: Kurztext ist Gegenpartei und Text', () => {
    expect(textTeile({ kurztext: 'LERNPORTAL, MOUNTAIN VIEW US', partei: '', zweck: '' })).toEqual({ gegenpartei: 'LERNPORTAL, MOUNTAIN VIEW US', buchungstext: 'LERNPORTAL, MOUNTAIN VIEW US' });
    expect(textTeile({ kurztext: '', partei: '', zweck: '' })).toEqual({ gegenpartei: '(ohne Text)', buchungstext: '(ohne Text)' });
  });
  it('kürzt auf 200 Zeichen', () => {
    expect(textTeile({ kurztext: '', partei: 'A', zweck: 'x'.repeat(300) }).buchungstext).toHaveLength(200);
  });
});
