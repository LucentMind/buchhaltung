import { describe, expect, it } from 'vitest';
import { datumDe, datumKurz, fristStatus, heuteIso, HERKUNFT_NAMEN, mitVorzeichen, protokollAktion, saldoSH, STEUER_KURZ, tageZwischen, zahl } from './anzeige';

describe('anzeige', () => {
  it('formatiert Daten deutsch', () => {
    expect(datumDe('2026-07-31')).toBe('31.07.2026');
    expect(datumKurz('2026-07-31')).toBe('31.07.');
  });

  it('nimmt als heute das lokale Datum', () => {
    expect(heuteIso(new Date(2026, 9, 27, 0, 30))).toBe('2026-10-27');
  });

  it('zählt Tage über Monatsgrenzen und rückwärts', () => {
    expect(tageZwischen('2026-07-31', '2026-10-28')).toBe(89);
    expect(tageZwischen('2026-10-28', '2026-12-31')).toBe(64);
    expect(tageZwischen('2026-10-28', '2026-07-31')).toBe(-89);
  });

  it('zeigt Zahlen ohne Euro mit typografischem Minus', () => {
    expect(zahl(128_000)).toBe('1.280,00');
    expect(zahl(-23_918)).toBe('−239,18');
    expect(zahl(0)).toBe('0,00');
  });

  it('zeigt Salden mit S und H statt Vorzeichen', () => {
    expect(saldoSH(1_462_318)).toBe('14.623,18 S');
    expect(saldoSH(-2_500_000)).toBe('25.000,00 H');
    expect(saldoSH(0)).toBe('0,00');
  });

  it('beschreibt Fristen relativ zu heute', () => {
    expect(fristStatus({ faelligAm: '2026-07-31', erledigtAm: null }, '2026-10-28')).toEqual({ text: '89 Tage überfällig', ton: 'fehler' });
    expect(fristStatus({ faelligAm: '2026-12-31', erledigtAm: null }, '2026-10-28')).toEqual({ text: 'in 64 Tagen', ton: 'neutral' });
    expect(fristStatus({ faelligAm: '2026-11-04', erledigtAm: null }, '2026-10-28')).toEqual({ text: 'in 7 Tagen', ton: 'warnung' });
    expect(fristStatus({ faelligAm: '2026-10-28', erledigtAm: null }, '2026-10-28')).toEqual({ text: 'heute fällig', ton: 'warnung' });
    expect(fristStatus({ faelligAm: '2026-10-27', erledigtAm: null }, '2026-10-28')).toEqual({ text: '1 Tag überfällig', ton: 'fehler' });
    expect(fristStatus({ faelligAm: '2025-07-31', erledigtAm: '2026-10-28' }, '2026-10-28')).toEqual({ text: 'erledigt 28.10.2026', ton: 'ok' });
  });

  it('übersetzt Rohwerte in Klartext', () => {
    expect(HERKUNFT_NAMEN.migration).toBe('Excel-Archiv');
    expect(HERKUNFT_NAMEN.bankimport).toBe('Bank-Import');
    expect(STEUER_KURZ.RC19_DRITT).toBe('§ 13b Drittland');
    expect(protokollAktion('jahr_abgeschlossen')).toBe('Geschäftsjahr abgeschlossen');
    expect(protokollAktion('neue_aktion')).toBe('neue aktion');
  });
});

describe('mitVorzeichen', () => {
  it('setzt Plus und typografisches Minus', () => {
    expect(mitVorzeichen(28_621)).toBe('+286,21 €');
    expect(mitVorzeichen(-23_918)).toBe('−239,18 €');
    expect(mitVorzeichen(0)).toBe('0,00 €');
  });
});
