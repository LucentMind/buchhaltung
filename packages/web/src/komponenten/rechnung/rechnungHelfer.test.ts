import { describe, expect, it } from 'vitest';
import { ganzerMonat, leererEntwurf, mailtoLink } from './rechnungHelfer';

describe('rechnungHelfer', () => {
  it('mailto mit Betreff und Text, kodiert', () => {
    const l = mailtoLink({ nummer: 'R-00012', bruttoCent: 154_700, faelligAm: '2026-11-16' }, 'buchhaltung@kundenfirma.de', 'Muster GmbH');
    expect(l.startsWith('mailto:buchhaltung@kundenfirma.de?subject=Rechnung%20R-00012&body=')).toBe(true);
    expect(decodeURIComponent(l.split('body=')[1]!)).toContain('1.547,00 € bis zum 16.11.2026');
  });
  it('ganzer Monat', () => {
    expect(ganzerMonat('2026-02-14')).toEqual({ von: '2026-02-01', bis: '2026-02-28' });
  });
  it('leerer Entwurf: Leistung im Vormonat', () => {
    expect(leererEntwurf(1, '2026-11-02')).toMatchObject({ kundeId: 1, rechnungsdatum: '2026-11-02', leistungVon: '2026-10-01', leistungBis: '2026-10-31', preisart: 'netto', positionen: [] });
  });
});
