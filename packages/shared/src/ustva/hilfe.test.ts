import { describe, expect, it } from 'vitest';
import { elsterTabelle, type UstWerte } from '../elster/index';
import { USTVA_FELDER, ausfuellhilfeUstva, ustvaAbweichungen } from './hilfe';

const leer: UstWerte = {
  umsatz19Cent: 0, umsatz7Cent: 0, freiCent: 0, igErwerbCent: 0, igErwerbSteuerCent: 0, rcEuCent: 0, rcDrittCent: 0, rcEuSteuerGebuchtCent: 0, rcDrittSteuerGebuchtCent: 0,
  rcSteuerGebuchtCent: 0, ust19GebuchtCent: 0, ust7GebuchtCent: 0, vorsteuerCent: 0, vorsteuerIgCent: 0, vorsteuer13bCent: 0, vorauszahlungenCent: 0,
};

describe('ausfuellhilfeUstva', () => {
  it('Bemessungsgrundlagen in vollen Euro, Kz 83 wie ELSTER aus vollen Euro', () => {
    const w: UstWerte = {
      ...leer, umsatz19Cent: 100_050, ust19GebuchtCent: 19_010, vorsteuerCent: 1_900, igErwerbCent: 10_000, igErwerbSteuerCent: 1_900, vorsteuerIgCent: 1_900,
      rcEuCent: 5_000, rcEuSteuerGebuchtCent: 950, rcSteuerGebuchtCent: 950, vorsteuer13bCent: 950,
    };
    const h = ausfuellhilfeUstva(2026, '03', w, 0);
    const feld = (s: string) => h.felder.find((f) => f.schluessel === s);
    expect(h).toMatchObject({ art: 'ustva', jahr: 2026, zeitraum: '03' });
    expect(h.einstieg).toMatch(/Umsatzsteuer-Voranmeldung 2026.*„März“/);
    expect(feld('ustva.umsatz19')).toMatchObject({ kennzahl: '81', copy: '1000' });
    expect(feld('ustva.umsatz19')?.herleitung).toMatch(/gebucht 190,10 €; ELSTER rechnet 19 % aus 1\.000,00 € = 190,00 €/);
    expect(feld('ustva.igErwerb19')).toMatchObject({ kennzahl: '89', copy: '100' });
    expect(feld('ustva.rcEu')).toMatchObject({ kennzahl: '46', copy: '50' });
    expect(feld('ustva.rcEuSteuer')).toMatchObject({ kennzahl: '47', copy: '9,50' });
    expect(feld('ustva.vorsteuer')).toMatchObject({ kennzahl: '66', copy: '19,00' });
    expect(feld('ustva.umsatz7')).toBeUndefined();
    expect(feld('ustva.svzAbzug')).toBeUndefined();
    // 190,00 + 19,00 + 9,50 − 19,00 − 19,00 − 9,50
    expect(h.kz83Cent).toBe(17_100);
    expect(feld('ustva.verbleibend')).toMatchObject({ kennzahl: '83', copy: '171,00', aktion: 'pruefen' });
    expect(h.kennzahlen).toEqual({ '81': 100_000, '89': 10_000, '46': 5_000, '47': 950, '66': 1_900, '61': 1_900, '67': 950, '83': 17_100 });
  });

  it('zieht die Sondervorauszahlung als Kz 39 ab', () => {
    const h = ausfuellhilfeUstva(2026, '12', { ...leer, umsatz19Cent: 1_000_000, ust19GebuchtCent: 190_000 }, 50_000);
    expect(h.felder.find((f) => f.schluessel === 'ustva.svzAbzug')).toMatchObject({ kennzahl: '39', copy: '500,00' });
    expect(h.kz83Cent).toBe(140_000);
  });

  it('Pflichtfelder 81 und 83 auch bei null; Überschuss negativ', () => {
    const h = ausfuellhilfeUstva(2026, '41', { ...leer, vorsteuerCent: 2_500 }, 0);
    expect(h.felder.map((f) => f.kennzahl)).toEqual(['81', '66', '83']);
    expect(h.kz83Cent).toBe(-2_500);
    expect(h.kennzahlen).toEqual({ '66': 2_500, '83': -2_500 });
  });
});

describe('ustvaAbweichungen', () => {
  it('vergleicht Schnappschuss und aktuelle Werte je Kennzahl in der Reihenfolge des Vordrucks', () => {
    expect(ustvaAbweichungen(2026, { '81': 100_000, '83': 19_000 }, { '83': 22_800, '81': 120_000 })).toEqual([
      { kennzahl: '81', bezeichnung: expect.stringContaining('19 %'), uebermitteltCent: 100_000, aktuellCent: 120_000 },
      { kennzahl: '83', bezeichnung: expect.stringContaining('Verbleibende'), uebermitteltCent: 19_000, aktuellCent: 22_800 },
    ]);
    expect(ustvaAbweichungen(2026, { '81': 100_000 }, { '81': 100_000 })).toEqual([]);
  });

  it('Zeilentabellen 2024 und 2025 enthalten alle Felder der Voranmeldung mit Kennzahl', () => {
    for (const jahr of [2024, 2025]) for (const s of USTVA_FELDER) expect(elsterTabelle(jahr).tabelle[s].kennzahl, `${jahr} ${s}`).toMatch(/^\d+$/);
  });
});
