import { describe, expect, it } from 'vitest';
import { ibanGruppiert, normalisiereIban, pruefeIban } from './iban';
import { formatiereNummer, kreisJahr, normalisiereNummer, pruefeNummernformat } from './nummern';
import { ersetzePlatzhalter } from './platzhalter';

describe('Nummernformat', () => {
  it('Papierkram-Kreis ohne Jahr', () => {
    expect(pruefeNummernformat('R-{N:5}')).toBeNull();
    expect(formatiereNummer('R-{N:5}', 12, 2026)).toBe('R-00012');
    expect(kreisJahr('R-{N:5}', 2026)).toBe(0);
  });
  it('mit Jahr', () => {
    expect(formatiereNummer('RE-{JJJJ}-{N:4}', 7, 2027)).toBe('RE-2027-0007');
    expect(kreisJahr('RE-{JJJJ}-{N:4}', 2027)).toBe(2027);
  });
  it('lehnt ungültige Formate ab', () => {
    expect(pruefeNummernformat('R-0001')).toMatch(/\{N:k\}/);
    expect(pruefeNummernformat('R-{N:5}-{N:2}')).toMatch(/genau einen/);
    expect(pruefeNummernformat('R-{N:0}')).toMatch(/1 bis 9/);
    expect(pruefeNummernformat('R-{X}-{N:3}')).toMatch(/Unbekannter Platzhalter/);
    expect(pruefeNummernformat('R {N:3}')).toMatch(/Erlaubt/);
    expect(pruefeNummernformat('ABCDEFGHIJKLMNOPQRSTU-{N:9}')).toMatch(/30 Zeichen/);
  });
  it('normalisiert für den Abgleich', () => {
    expect(normalisiereNummer('r 000-12')).toBe('R00012');
    expect(normalisiereNummer('R-00012')).toBe('R00012');
  });
});

describe('IBAN', () => {
  it('prüft die Prüfziffer und gruppiert', () => {
    const iban = normalisiereIban('DE89 3704 0044 0532 0130 00');
    expect(iban).toBe('DE89370400440532013000');
    expect(pruefeIban(iban)).toBe(true);
    expect(pruefeIban('DE89370400440532013000'.replace(/^DE89/, 'DE88'))).toBe(false);
    expect(ibanGruppiert(iban)).toBe('DE89 3704 0044 0532 0130 00');
  });
});

describe('Platzhalter', () => {
  it('ersetzt bekannte, lässt unbekannte stehen', () => {
    expect(ersetzePlatzhalter('Bis {faellig_am}: {betrag} ({x})', { faellig_am: '03.11.2026', betrag: '1.547,00 €' })).toBe('Bis 03.11.2026: 1.547,00 € ({x})');
  });
  it('ersetzt nur eigene Schlüssel, nicht die der Prototyp-Kette', () => {
    expect(ersetzePlatzhalter('{constructor} {__proto__}', {})).toBe('{constructor} {__proto__}');
  });
});
