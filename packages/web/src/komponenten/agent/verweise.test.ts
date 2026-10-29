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
  it('verlinkt die Rechnungsseiten', () => {
    expect(verweiseZuLinks('[Seite Rechnungen], [Seite Offene Posten] und [Seite Kunden & Artikel]'))
      .toBe('[Seite Rechnungen](/rechnungen), [Seite Offene Posten](/offene-posten) und [Seite Kunden & Artikel](/kunden-artikel)');
  });
});
