import { describe, expect, it } from 'vitest';
import { istGueltigesIsoDatum, jahrVon, letzterTagImMonat, parseDatum, toIso } from './datum';

describe('parseDatum', () => {
  it('liest deutsches Datum', () => {
    expect(parseDatum('16.11.2017')).toEqual({ iso: '2017-11-16' });
    expect(parseDatum('1.2.2018')).toEqual({ iso: '2018-02-01' });
  });
  it('liest ISO-Datum', () => {
    expect(parseDatum('2024-01-31')).toEqual({ iso: '2024-01-31' });
  });
  it('liest Excel-Seriennummern als Zahl und als Text', () => {
    expect(parseDatum(45138)).toEqual({ iso: '2023-07-31' });
    expect(parseDatum(45322)).toEqual({ iso: '2024-01-31' });
    expect(parseDatum('45657')).toEqual({ iso: '2024-12-31' });
    expect(parseDatum(45688.0)).toEqual({ iso: '2025-01-31' });
  });
  it('repariert ungültige Tage auf den Monatsletzten', () => {
    expect(parseDatum('30.02.2023')).toEqual({
      iso: '2023-02-28',
      reparatur: 'Datum 30.02.2023 ungültig, auf 2023-02-28 gesetzt',
    });
    expect(parseDatum('30.02.2024').iso).toBe('2024-02-29');
    expect(parseDatum('31.04.2021').iso).toBe('2021-04-30');
  });
  it('wirft bei Unlesbarem', () => {
    expect(() => parseDatum('gestern')).toThrow(/Ungültiges Datum/);
    expect(() => parseDatum('01.13.2020')).toThrow(/Ungültiges Datum/);
    expect(() => parseDatum('00.01.2020')).toThrow(/Ungültiges Datum/);
    expect(() => parseDatum('')).toThrow(/Ungültiges Datum/);
  });
  it('rundet Seriennummern mit Uhrzeit auf den Tag ab', () => {
    expect(parseDatum(45138.75)).toEqual({ iso: '2023-07-31' });
  });
  it('lehnt Seriennummern und Jahre außerhalb des Bereichs ab', () => {
    expect(() => parseDatum(2958466)).toThrow(/Ungültiges Datum/);
    expect(() => parseDatum('20240131')).toThrow(/Ungültiges Datum/);
    expect(() => parseDatum('01.01.1899')).toThrow(/Ungültiges Datum/);
    expect(() => parseDatum('3000-01-01')).toThrow(/Ungültiges Datum/);
    expect(parseDatum(2958465)).toEqual({ iso: '9999-12-31' });
    expect(parseDatum('01.01.1900')).toEqual({ iso: '1900-01-01' });
  });
});

describe('Hilfsfunktionen', () => {
  it('jahrVon liest das Jahr', () => {
    expect(jahrVon('2024-12-31')).toBe(2024);
  });
  it('letzterTagImMonat kennt Schaltjahre', () => {
    expect(letzterTagImMonat(2024, 2)).toBe(29);
    expect(letzterTagImMonat(2023, 2)).toBe(28);
    expect(letzterTagImMonat(2023, 12)).toBe(31);
  });
  it('toIso füllt mit Nullen', () => {
    expect(toIso(2017, 1, 5)).toBe('2017-01-05');
  });
  it('istGueltigesIsoDatum erkennt Reparaturfälle als ungültig', () => {
    expect(istGueltigesIsoDatum('2024-02-29')).toBe(true);
    expect(istGueltigesIsoDatum('2023-02-29')).toBe(false);
    expect(istGueltigesIsoDatum('31.12.2023')).toBe(false);
    expect(istGueltigesIsoDatum('')).toBe(false);
  });
  it('istGueltigesIsoDatum lehnt Reparaturfälle in ISO-Form und falsche Längen ab', () => {
    expect(istGueltigesIsoDatum('2023-02-30')).toBe(false);
    expect(istGueltigesIsoDatum('2024-1-1')).toBe(false);
  });
});
