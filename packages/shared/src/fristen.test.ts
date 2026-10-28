import { describe, expect, it } from 'vitest';
import { fristen, naechsterWerktag } from './fristen';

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
