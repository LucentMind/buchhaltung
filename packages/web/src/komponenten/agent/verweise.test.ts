import { describe, expect, it } from 'vitest';
import { verweiseZuLinks } from './verweise';

describe('verweiseZuLinks', () => {
  it('macht Buchung, Konto und Seite zu Links', () => {
    expect(verweiseZuLinks('Siehe [Buchung 123] auf [Konto 1200] und [Seite Abschluss].'))
      .toBe('Siehe [Buchung 123](/buchen?beleg=123) auf [Konto 1200](/konten?konto=1200) und [Seite Abschluss](/abschluss).');
  });
  it('lässt unbekannte Seiten und fertige Links in Ruhe', () => {
    expect(verweiseZuLinks('[Seite Nirgendwo] und [Buchung 5](/x)')).toBe('[Seite Nirgendwo] und [Buchung 5](/x)');
  });
});
