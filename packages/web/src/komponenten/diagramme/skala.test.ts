import { describe, expect, it } from 'vitest';
import { achsenText, achsenwerte, linear, wasserfallBalken } from './skala';

describe('skala', () => {
  it('bildet linear ab', () => {
    const y = linear([0, 600_000], [196, 16]);
    expect(y(0)).toBe(196);
    expect(y(600_000)).toBe(16);
    expect(y(300_000)).toBe(106);
  });

  it('wählt runde Achsenwerte, die min und max einschließen', () => {
    expect(achsenwerte(0, 574_318)).toEqual([0, 200_000, 400_000, 600_000]);
    expect(achsenwerte(-23_918, 128_000)).toEqual([-50_000, 0, 50_000, 100_000, 150_000]);
    expect(achsenwerte(5, 5)).toEqual([5, 5.25, 5.5, 5.75, 6]);
  });

  it('beschriftet Achsen in vollen Euro', () => {
    expect(achsenText(600_000)).toBe('6.000');
    expect(achsenText(-50_000)).toBe('−500');
  });

  it('stapelt einen Wasserfall vom Umsatz zum Ergebnis', () => {
    const b = wasserfallBalken([
      { name: 'Umsatzerlöse', cent: 128_000, art: 'start' },
      { name: 'Abschreibungen', cent: -21_745, art: 'delta' },
      { name: 'sonst. Aufwand', cent: -130_173, art: 'delta' },
      { name: 'Ergebnis', cent: 0, art: 'summe' },
    ]);
    expect(b.map((x) => [x.von, x.bis])).toEqual([[0, 128_000], [128_000, 106_255], [106_255, -23_918], [0, -23_918]]);
    expect(b[3]!.cent).toBe(-23_918);
  });
});
