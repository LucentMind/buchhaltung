import { describe, expect, it } from 'vitest';
import { datumBerlin } from '../src/zeit';

describe('datumBerlin', () => {
  it('liefert den Berliner Kalendertag, Sommer- und Winterzeit', () => {
    expect(datumBerlin(Date.UTC(2026, 6, 31, 22, 30))).toBe('2026-08-01'); // MESZ = UTC+2
    expect(datumBerlin(Date.UTC(2026, 6, 31, 21, 30))).toBe('2026-07-31');
    expect(datumBerlin(Date.UTC(2026, 11, 31, 23, 30))).toBe('2027-01-01'); // MEZ = UTC+1
    expect(datumBerlin('2026-03-01T12:00:00.000Z')).toBe('2026-03-01');
    expect(datumBerlin(new Date(Date.UTC(2026, 0, 15)))).toBe('2026-01-15');
  });
});
