import { describe, expect, it } from 'vitest';
import { fristen, naechsterWerktag, svzFrist, ustvaFristen } from './fristen';

describe('Fristen', () => {
  it('verschiebt Wochenenden auf Montag', () => {
    expect(naechsterWerktag('2026-07-31')).toBe('2026-07-31'); // Freitag
    expect(naechsterWerktag('2027-07-31')).toBe('2027-08-02'); // Samstag
    expect(naechsterWerktag('2027-02-28')).toBe('2027-03-01'); // Sonntag
  });

  it('ohne Beratung: Erklärungen und E-Bilanz zum 31.07., Offenlegung zum 31.12. des Folgejahres', () => {
    expect(fristen(2025, false)).toEqual([
      { art: 'ust', datum: '2026-07-31' },
      { art: 'kst', datum: '2026-07-31' },
      { art: 'gewst', datum: '2026-07-31' },
      { art: 'ebilanz', datum: '2026-07-31' },
      { art: 'offenlegung', datum: '2026-12-31' },
    ]);
  });

  it('mit Beratung: Ende Februar des übernächsten Jahres', () => {
    expect(fristen(2025, true)[0]).toEqual({ art: 'ust', datum: '2027-03-01' });
    expect(fristen(2027, true)[0]).toEqual({ art: 'ust', datum: '2029-02-28' }); // Mittwoch
  });

  it('berücksichtigt die verlängerten Fristen nach Art. 97 § 36 EGAO', () => {
    expect(fristen(2023, false)[0]?.datum).toBe('2024-09-02'); // 31.08.2024 ist Samstag
    expect(fristen(2024, true)[0]?.datum).toBe('2026-04-30');
  });
});

describe('ustvaFristen', () => {
  it('monatlich: 10. des Folgemonats, Wochenende auf Montag, Dezember im Folgejahr', () => {
    const f = ustvaFristen(2026, 'monat', false);
    expect(f).toHaveLength(12);
    expect(f[2]).toEqual({ zeitraum: '03', datum: '2026-04-10' });
    expect(f[3]).toEqual({ zeitraum: '04', datum: '2026-05-11' });
    expect(f[11]).toEqual({ zeitraum: '12', datum: '2027-01-11' });
  });

  it('Dauerfristverlängerung verschiebt um einen Monat', () => {
    expect(ustvaFristen(2026, 'monat', true)[11]).toEqual({ zeitraum: '12', datum: '2027-02-10' });
    expect(ustvaFristen(2026, 'quartal', true)[0]).toEqual({ zeitraum: '41', datum: '2026-05-11' });
  });

  it('vierteljährlich und befreit', () => {
    expect(ustvaFristen(2026, 'quartal', false).map((x) => x.datum)).toEqual(['2026-04-10', '2026-07-10', '2026-10-12', '2027-01-11']);
    expect(ustvaFristen(2026, 'keine', false)).toEqual([]);
  });

  it('Sondervorauszahlung am 10.02., am Wochenende am Montag', () => {
    expect(svzFrist(2026)).toBe('2026-02-10');
    expect(svzFrist(2029)).toBe('2029-02-12');
  });
});
