import { describe, expect, it } from 'vitest';
import { standardZeitraum, svzVorbelegung, zahlungVorbelegung } from './ustvaHelfer';

describe('ustvaHelfer', () => {
  it('Zahlung im Jahr des Zeitraums auf 1780, im Folgejahr auf 1790, Überschuss als Erstattung', () => {
    expect(zahlungVorbelegung(2026, '03', 1_900, '2026-04-09')).toEqual({ datum: '2026-04-09', text: 'USt-Vorauszahlung 03/2026', betrag: '19,00', richtung: 'ausgabe', gegenkonto: '1780' });
    expect(zahlungVorbelegung(2026, '44', 1_900, '2027-01-08')).toMatchObject({ text: 'USt-Vorauszahlung Q4/2026', gegenkonto: '1790' });
    expect(zahlungVorbelegung(2026, '03', -2_500, '2026-04-20')).toMatchObject({ text: 'USt-Erstattung 03/2026', betrag: '25,00', richtung: 'einnahme' });
    expect(svzVorbelegung(2026, 12_300, '2026-02-09')).toEqual({ datum: '2026-02-09', text: 'USt-Sondervorauszahlung 2026', betrag: '123,00', richtung: 'ausgabe', gegenkonto: '1781' });
  });

  it('wählt zuerst Überfälliges, Abweichendes oder Offenes, sonst den letzten abgelaufenen Zeitraum', () => {
    expect(standardZeitraum([{ zeitraum: '41', status: 'uebermittelt' }, { zeitraum: '42', status: 'offen' }, { zeitraum: '43', status: 'laufend' }])).toBe('42');
    expect(standardZeitraum([{ zeitraum: '41', status: 'uebermittelt' }, { zeitraum: '42', status: 'laufend' }])).toBe('41');
    expect(standardZeitraum([{ zeitraum: '41', status: 'laufend' }])).toBe('41');
    expect(standardZeitraum([])).toBeNull();
  });
});
